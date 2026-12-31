import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Check, Palette, RotateCcw, Search, Sparkles, Wrench } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { careerService, type CareerRecord } from '@/services/career'
import { circuits, teams, findCanonicalDriver } from '@/data/game'
import { teamManagementService, type SeasonEventRecord } from '@/services/teamManagement'
import Garagem2DCarros from '@/components/garagem/Garagem2DCarros'
import {
  CARRO_BASE,
  CORES_PADRAO,
  PADROES,
  SEM_AVARIA,
  aplicarAvaria,
  lerPintura,
  normalizarCor,
  pintar,
  salvarPintura,
  segmentar,
  type CoresDoJogador,
  type Padrao,
} from '@/services/garagem2d'

/**
 * GARAGEM-2D-01R (29/12/2026) — PINTURA POR EQUIPE, as 33.
 *
 * PEDIDO DO DONO, com a tela na mão: "temos que fazer isto por equipe (as 33)".
 *
 * O QUE MUDOU: a garagem deixou de ser só "o carro da minha equipe". Agora tem um
 * seletor com as 33 equipes do catálogo e uma pintura PRÓPRIA para cada uma.
 *
 * E O ERRO QUE ESTAVA NA TELA ("O carro base não carregou"): a URL do arquivo era
 * relativa. O app mora em `*.goskip.app` e a API em `*.shrd00.internal.goskip.dev`;
 * pedir `/api/files/...` no domínio do app devolve o `index.html` (200, text/html).
 *
 * LIV-02 BUSCA DE GP (31/12/2026) — pedido do dono:
 *   "temos que poder buscar os GPs com digitação de parte do nome (busca)"
 * Antes era um `<select>` com 24 opções; só dava para percorrer a lista. Agora há
 * um campo de texto que filtra por PARTE do nome do circuito (sem acento, sem
 * caixa) ou pelo número da rodada, e o resultado é clicável.
 */

/** Remove acentos e baixa a caixa — é o que faz "interlagos" achar "Interlagos". */
function semAcento(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

export default function Garagem2DPage() {
  const navigate = useNavigate()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const originalRef = useRef<ImageData | null>(null)
  const segRef = useRef<Uint8Array | null>(null)

  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [padraoId, setPadraoId] = useState(1)
  const [cores, setCores] = useState<CoresDoJogador>(CORES_PADRAO)
  const [pintando, setPintando] = useState(false)
  const [verAvaria, setVerAvaria] = useState(false)

  /** Equipe que está sendo editada. Começa na equipe do jogador. */
  const equipeId = useMemo(() => {
    const minha = career?.managed_team_id
    return minha && teams.some((t) => t.id === minha) ? minha : teams[0].id
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [career?.managed_team_id])
  const [editando, setEditando] = useState<string>('')
  const equipe = useMemo(
    () => teams.find((t) => t.id === (editando || equipeId)) || teams[0],
    [editando, equipeId],
  )

  const padrao: Padrao = useMemo(
    () => PADROES.find((p) => p.id === padraoId) || PADROES[0],
    [padraoId],
  )

  /** Quantas das 33 já têm pintura própria salva. */
  const [pintadas, setPintadas] = useState<number>(0)

  // LIV-02 PARTE 1 — GP selecionado (livery automática) e pilotos da equipe.
  const [eventos, setEventos] = useState<SeasonEventRecord[]>([])
  const [gpIdx, setGpIdx] = useState(0)
  const [buscaGp, setBuscaGp] = useState('')
  const circuitoAtual = eventos[gpIdx]?.circuit_id || circuits[0]?.id || ''

  /** GPs que casam com o texto digitado (nome parcial ou número da rodada). */
  const gpsFiltrados = useMemo(() => {
    const termo = semAcento(buscaGp.trim())
    const lista = eventos.map((ev, i) => ({ ev, i }))
    if (!termo) return lista
    return lista.filter(({ ev }) => {
      const nome = semAcento(ev.track_name || '')
      const rodada = String(ev.round ?? '')
      return nome.includes(termo) || rodada === termo || rodada.startsWith(termo)
    })
  }, [eventos, buscaGp])

  const pilotosEquipe = useMemo(() => {
    const cfg = career?.teams_config_frozen?.find((tc) => tc.teamId === equipe?.id)
    return [cfg?.driver1Id, cfg?.driver2Id]
  }, [career?.teams_config_frozen, equipe?.id])
  const nomesPilotos = useMemo(
    () =>
      pilotosEquipe.map((id) => {
        const d = findCanonicalDriver(id)
        return d ? `${d.nome} (nº ${d.numeroPreferido})` : ''
      }),
    [pilotosEquipe],
  )
  // FIX Nº DO CARRO 2: o card de cada carro exibe o número canônico DO SEU
  // piloto (Bortoleto 5, Hülkenberg 27) — nunca o herdado da linha do outro.
  const numerosPilotos = useMemo(
    () =>
      pilotosEquipe.map((id) => {
        const d = findCanonicalDriver(id)
        return d ? String(d.numeroPreferido ?? '') : ''
      }),
    [pilotosEquipe],
  )

  // Eventos da temporada corrente (para a busca de GP da livery).
  useEffect(() => {
    if (!career) return
    let ativo = true
    teamManagementService
      .ensureSeasonInitialized(career)
      .then(({ events }) => {
        if (ativo) setEventos(events)
      })
      .catch(() => {
        /* sem temporada (ex: sem carreira) — a busca fica só com o catálogo */
      })
    return () => {
      ativo = false
    }
  }, [career])

  // ---------------------------------------------------------------- carregar
  useEffect(() => {
    let ativo = true
    const carregar = async () => {
      try {
        setCarregando(true)
        setErro(null)
        const car = await careerService.getActiveCareer()
        if (!ativo) return
        setCareer(car)
        setEditando(car?.managed_team_id || teams[0].id)

        // carro do acervo, segmentado uma vez
        const img = new Image()
        img.crossOrigin = 'anonymous'
        await new Promise<void>((ok, falha) => {
          img.onload = () => ok()
          img.onerror = () =>
            falha(
              new Error('O carro base não carregou. A imagem do acervo não abriu neste navegador.'),
            )
          img.src = CARRO_BASE.url
        })
        // BLINDAGEM (29/12/2026): um WebP válido chegou ao navegador e decodificou como
        // 0×0 — a página ficava sem carro e SEM erro, parecendo "não carregou".
        if (!img.naturalWidth || !img.naturalHeight) {
          throw new Error(
            `A imagem do carro abriu vazia (${img.naturalWidth}×${img.naturalHeight}). Troque o arquivo no acervo — o canvas não tem o que pintar.`,
          )
        }
        const c = document.createElement('canvas')
        c.width = img.naturalWidth || CARRO_BASE.largura
        c.height = img.naturalHeight || CARRO_BASE.altura
        const ctx = c.getContext('2d', { willReadFrequently: true })
        if (!ctx) throw new Error('Canvas 2D indisponível neste navegador.')
        ctx.drawImage(img, 0, 0)
        const dados = ctx.getImageData(0, 0, c.width, c.height)
        originalRef.current = dados
        segRef.current = segmentar(dados)
        if (ativo) setCarregando(false)
      } catch (e) {
        if (ativo) {
          setErro(e instanceof Error ? e.message : 'Falha ao abrir a garagem.')
          setCarregando(false)
        }
      }
    }
    carregar()
    return () => {
      ativo = false
    }
  }, [])

  // ------------------------------------------------- pintura da equipe ativa
  // Trocar de equipe carrega o que já foi salvo para ELA (ou as cores do catálogo).
  useEffect(() => {
    if (!equipe) return
    const salva = lerPintura(equipe.id)
    if (salva) {
      setPadraoId(salva.padraoId)
      setCores(salva.cores)
    } else {
      setPadraoId(1)
      setCores({
        principal: normalizarCor(equipe.corPrimaria, CORES_PADRAO.principal),
        secundaria: normalizarCor(equipe.corSecundaria, CORES_PADRAO.secundaria),
        destaque: CORES_PADRAO.destaque,
      })
    }
    let n = 0
    for (const t of teams) if (lerPintura(t.id)) n++
    setPintadas(n)
  }, [equipe?.id])

  // ----------------------------------------------------------------- pintar
  const desenhar = useCallback(() => {
    const canvas = canvasRef.current
    const dados = originalRef.current
    const seg = segRef.current
    if (!canvas || !dados || !seg) return
    setPintando(true)
    canvas.width = dados.width
    canvas.height = dados.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const pintado = pintar(dados, seg, padrao, cores)
    const final = verAvaria
      ? aplicarAvaria(pintado, { ...SEM_AVARIA, semAsaTraseira: true })
      : pintado
    ctx.putImageData(final, 0, 0)
    setPintando(false)
  }, [padrao, cores, verAvaria])

  useEffect(() => {
    if (!carregando && !erro) desenhar()
  }, [carregando, erro, desenhar])

  // ---------------------------------------------------------------- salvar
  const salvar = () => {
    if (!equipe) return
    salvarPintura(equipe.id, { padraoId, cores })
    let n = 0
    for (const t of teams) if (lerPintura(t.id)) n++
    setPintadas(n)
    toast.success(`Pintura salva para ${equipe.nome}.`)
  }

  /** Pinta a equipe ativa com as cores do catálogo e salva. */
  const usarCoresDaEquipe = () => {
    if (!equipe) return
    setCores({
      principal: normalizarCor(equipe.corPrimaria, CORES_PADRAO.principal),
      secundaria: normalizarCor(equipe.corSecundaria, CORES_PADRAO.secundaria),
      destaque: CORES_PADRAO.destaque,
    })
  }

  return (
    <div className="space-y-4 animate-in fade-in pb-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="gap-1 px-2" onClick={() => navigate(-1)}>
              <ArrowLeft className="w-4 h-4" /> Voltar
            </Button>
            <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Garagem 2D · pintura por equipe
            </span>
          </div>
          <h1 className="text-2xl font-black tracking-tight mt-1 flex items-center gap-2">
            <Palette className="w-6 h-6 text-primary" /> Garagem
          </h1>
          <p className="text-xs font-mono text-muted-foreground">
            {pintadas} de {teams.length} equipes com pintura própria · trocar de padrão não perde as
            cores
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={verAvaria ? 'default' : 'outline'}
            className="h-9 gap-1.5"
            onClick={() => setVerAvaria((v) => !v)}
            title="Mostra o carro sem asa traseira, como a corrida desenha depois de uma batida"
          >
            <Wrench className="w-4 h-4" /> Testar avaria
          </Button>
          <Button size="sm" variant="outline" className="h-9 gap-1.5" onClick={usarCoresDaEquipe}>
            <RotateCcw className="w-4 h-4" /> Cores da equipe
          </Button>
          <Button size="sm" className="h-9 gap-1.5 font-bold" onClick={salvar} disabled={!equipe}>
            <Check className="w-4 h-4" /> Salvar
          </Button>
        </div>
      </div>

      {erro && (
        <div className="rounded-xl border border-red-500/50 bg-red-950/60 p-4 text-xs font-mono text-red-200">
          {erro}
        </div>
      )}

      {/* SELETOR DAS 33 EQUIPES */}
      <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden">
        <div className="px-4 py-2.5 border-b border-border/40 flex items-center justify-between">
          <span className="text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-primary" /> Equipe
          </span>
          <span className="text-[10px] font-mono text-muted-foreground">
            editando <strong className="text-foreground">{equipe?.nome}</strong>
          </span>
        </div>
        <div className="p-2.5 grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-1.5 max-h-[190px] overflow-y-auto">
          {teams.map((t) => {
            const ativo = t.id === equipe?.id
            const temPintura = Boolean(lerPintura(t.id))
            const ehJogador = t.id === career?.managed_team_id
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setEditando(t.id)}
                aria-pressed={ativo}
                title={`${t.nome}${temPintura ? ' · pintura própria salva' : ''}`}
                className={`relative text-left rounded-lg border px-2 py-1.5 transition-colors ${
                  ativo
                    ? 'border-primary bg-primary/15'
                    : 'border-border/40 bg-black/30 hover:border-border'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0 border border-black/40"
                    style={{ background: t.corPrimaria }}
                  />
                  <span className={`text-[10px] font-bold truncate ${ativo ? 'text-primary' : ''}`}>
                    {t.nome}
                  </span>
                </span>
                <span className="text-[9px] font-mono text-muted-foreground block">
                  {t.codigo}
                  {ehJogador ? ' · sua' : ''}
                </span>
                {temPintura && (
                  <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-emerald-400" />
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* LIV-02 BUSCA DE GP (31/12/2026) — filtro por parte do nome do circuito. */}
      {eventos.length > 0 && (
        <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur px-4 py-2.5 space-y-2">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-[11px] font-black uppercase tracking-wider">GP da livery</span>
            <label className="flex items-center gap-1.5 rounded-lg border border-border/60 bg-black/40 px-2 py-1.5">
              <Search className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
              <input
                value={buscaGp}
                onChange={(e) => setBuscaGp(e.target.value)}
                placeholder="buscar GP por nome (ex.: interlagos)"
                aria-label="Buscar GP por parte do nome"
                className="bg-transparent text-xs font-mono w-[230px] focus:outline-none"
              />
            </label>
            <span className="text-[10px] font-mono text-muted-foreground">
              {gpsFiltrados.length} de {eventos.length} GPs · atual:{' '}
              <strong className="text-foreground">
                R{eventos[gpIdx]?.round} {eventos[gpIdx]?.track_name}
              </strong>
            </span>
          </div>
          <div className="flex gap-1.5 overflow-y-auto pb-1 max-h-[86px] flex-wrap">
            {gpsFiltrados.map(({ ev, i }) => {
              const ativo = i === gpIdx
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => setGpIdx(i)}
                  aria-pressed={ativo}
                  title={ev.track_name}
                  className={`shrink-0 rounded-lg border px-2 py-1 text-[10px] font-mono transition-colors ${
                    ativo
                      ? 'border-primary bg-primary/15 text-primary font-bold'
                      : 'border-border/40 bg-black/30 hover:border-border'
                  }`}
                >
                  R{ev.round} · {ev.track_name}
                </button>
              )
            })}
            {gpsFiltrados.length === 0 && (
              <span className="text-[10px] font-mono text-amber-300">
                Nenhum GP com “{buscaGp}”.
              </span>
            )}
          </div>
        </div>
      )}

      {/* LIV-02 PARTE 1 — os dois carros da equipe com as liveries oficiais (WebP) */}
      <Garagem2DCarros
        teamId={equipe?.id || ''}
        driver1Id={pilotosEquipe[0]}
        driver2Id={pilotosEquipe[1]}
        circuitId={circuitoAtual}
        nomesPilotos={nomesPilotos}
        buscaGp={buscaGp}
        numerosPilotos={numerosPilotos}
        careerId={career?.id}
        careerUserId={career?.user_id}
      />

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
        <div className="rounded-2xl border border-border/50 bg-[radial-gradient(ellipse_at_50%_45%,#16222f_0%,#0a1118_60%,#05080c_100%)] overflow-hidden">
          <div className="relative p-3">
            {carregando && (
              <div className="h-[320px] flex items-center justify-center text-xs font-mono text-muted-foreground">
                Carregando o carro…
              </div>
            )}
            <canvas
              ref={canvasRef}
              className="w-full h-auto block"
              style={{
                opacity: carregando || erro ? 0 : pintando ? 0.6 : 1,
                transition: 'opacity .12s',
              }}
            />
          </div>
          <div className="px-4 py-2.5 border-t border-border/40 flex items-center justify-between gap-3 text-[10px] font-mono text-muted-foreground">
            <span className="truncate">
              <strong className="text-foreground">{equipe?.nome}</strong> · padrão {padrao.nome} ·{' '}
              {padrao.descricao}
            </span>
            <span className="shrink-0">pneu e carbono nunca recebem tinta</span>
          </div>
        </div>

        <div className="space-y-3">
          <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden">
            <div className="px-4 py-2.5 border-b border-border/40 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-primary" />
              <span className="text-[11px] font-black uppercase tracking-wider">
                Padrão de pintura
              </span>
            </div>
            <div className="p-2.5 grid grid-cols-2 gap-2">
              {PADROES.map((p) => {
                const ativo = p.id === padraoId
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPadraoId(p.id)}
                    aria-pressed={ativo}
                    title={p.descricao}
                    className={`text-left rounded-xl border p-2 transition-colors ${
                      ativo
                        ? 'border-primary bg-primary/15'
                        : 'border-border/40 bg-black/30 hover:border-border'
                    }`}
                  >
                    <span className="text-[10px] font-mono block opacity-60">
                      {String(p.id).padStart(2, '0')}
                    </span>
                    <span className={`text-xs font-bold block ${ativo ? 'text-primary' : ''}`}>
                      {p.nome}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden">
            <div className="px-4 py-2.5 border-b border-border/40 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-primary" />
              <span className="text-[11px] font-black uppercase tracking-wider">
                Cores de {equipe?.nome}
              </span>
            </div>
            <div className="p-3 space-y-2.5">
              {(
                [
                  ['principal', 'Principal'],
                  ['secundaria', 'Secundária'],
                  ['destaque', 'Destaque'],
                ] as const
              ).map(([chave, label]) => (
                <label
                  key={chave}
                  className="flex items-center justify-between gap-3 cursor-pointer"
                >
                  <span className="text-xs font-mono text-muted-foreground">{label}</span>
                  <span className="flex items-center gap-2">
                    <code className="text-[10px] font-mono text-muted-foreground uppercase">
                      {cores[chave]}
                    </code>
                    <input
                      type="color"
                      value={cores[chave]}
                      onChange={(e) => setCores((c) => ({ ...c, [chave]: e.target.value }))}
                      className="w-9 h-7 rounded border border-border/50 bg-transparent cursor-pointer"
                      aria-label={label}
                    />
                  </span>
                </label>
              ))}
              <p className="text-[10px] font-mono text-muted-foreground leading-relaxed pt-1 border-t border-border/30">
                Cada equipe guarda a própria pintura. As cores são suas e ficam: trocar de padrão
                reorganiza essas três, nunca apaga.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
