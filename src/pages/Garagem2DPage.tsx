import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Check, Palette, RotateCcw, Sparkles, Wrench } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { careerService, type CareerRecord } from '@/services/career'
import {
  CARRO_BASE,
  CORES_PADRAO,
  PADROES,
  SEM_AVARIA,
  aplicarAvaria,
  lerPintura,
  pintar,
  salvarPintura,
  segmentar,
  type CoresDoJogador,
  type Padrao,
} from '@/services/garagem2d'

/**
 * GARAGEM-2D-01 (29/12/2026) — A GARAGEM PEDIDA PELO DONO.
 *
 * "vc pode ir construindo com o que temos a garagem 2d" e "o jogador pode mudar
 * de padrão sem perder as cores".
 *
 * O DESENHO DA TELA: o carro grande no centro, os seis padrões embaixo e as três
 * cores ao lado. Trocou de padrão, as cores ficam; trocou de cor, o padrão fica.
 * A pintura é gravada por EQUIPE, não no navegador — quem pinta é a equipe.
 *
 * NÃO é um editor de imagem: são três cores e seis arranjos. Mais que isso o
 * jogador desiste, e a decisão foi dele.
 */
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
  /** Modo "ver avaria": mostra o carro com as peças faltando, como na pista. */
  const [verAvaria, setVerAvaria] = useState(false)

  const equipeId = career?.managed_team_id || ''
  const padrao: Padrao = useMemo(
    () => PADROES.find((p) => p.id === padraoId) || PADROES[0],
    [padraoId],
  )

  // ---------------------------------------------------------------- carregar
  useEffect(() => {
    let ativo = true
    const carregar = async () => {
      try {
        setCarregando(true)
        const car = await careerService.getActiveCareer()
        if (!car) throw new Error('Não há carreira ativa. A garagem pinta o carro da sua equipe.')
        if (!ativo) return
        setCareer(car)

        // pintura já salva desta equipe
        const salva = lerPintura(car.managed_team_id)
        if (salva) {
          setPadraoId(salva.padraoId)
          setCores(salva.cores)
        }

        // carrega o carro do acervo e segmenta UMA vez (cache em ref)
        const img = new Image()
        img.crossOrigin = 'anonymous'
        await new Promise<void>((ok, falha) => {
          img.onload = () => ok()
          img.onerror = () => falha(new Error('O carro base não carregou.'))
          img.src = CARRO_BASE.url
        })
        const c = document.createElement('canvas')
        c.width = img.naturalWidth || CARRO_BASE.largura
        c.height = img.naturalHeight || CARRO_BASE.altura
        const ctx = c.getContext('2d', { willReadFrequently: true })
        if (!ctx) throw new Error('Canvas 2D indisponível neste navegador.')
        ctx.drawImage(img, 0, 0)
        const dados = ctx.getImageData(0, 0, c.width, c.height)
        originalRef.current = dados
        segRef.current = segmentar(dados)
        if (!ativo) return
        setCarregando(false)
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
      ? aplicarAvaria(pintado, {
          ...SEM_AVARIA,
          // demonstração do que a corrida vai desenhar; não é avaria real
          semAsaTraseira: true,
          asaDianteiraPct: 0,
        })
      : pintado
    ctx.putImageData(final, 0, 0)
    setPintando(false)
  }, [padrao, cores, verAvaria])

  useEffect(() => {
    if (!carregando && !erro) desenhar()
  }, [carregando, erro, desenhar])

  // ---------------------------------------------------------------- salvar
  const salvar = () => {
    if (!equipeId) return
    salvarPintura(equipeId, { padraoId, cores })
    toast.success(`Pintura salva em ${career?.name || 'sua equipe'}.`)
  }

  return (
    <div className="space-y-4 animate-in fade-in pb-10">
      {/* Cabeçalho */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="gap-1 px-2" onClick={() => navigate(-1)}>
              <ArrowLeft className="w-4 h-4" /> Voltar
            </Button>
            <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Garagem 2D · pintura da equipe
            </span>
          </div>
          <h1 className="text-2xl font-black tracking-tight mt-1 flex items-center gap-2">
            <Palette className="w-6 h-6 text-primary" /> Garagem
          </h1>
          <p className="text-xs font-mono text-muted-foreground">
            {career?.name || 'Sua equipe'} · escolha o padrão e as cores — trocar de padrão não
            perde as cores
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
          <Button
            size="sm"
            variant="outline"
            className="h-9 gap-1.5"
            onClick={() => setCores(CORES_PADRAO)}
          >
            <RotateCcw className="w-4 h-4" /> Cores originais
          </Button>
          <Button size="sm" className="h-9 gap-1.5 font-bold" onClick={salvar} disabled={!equipeId}>
            <Check className="w-4 h-4" /> Salvar pintura
          </Button>
        </div>
      </div>

      {erro && (
        <div className="rounded-xl border border-red-500/50 bg-red-950/60 p-4 text-xs font-mono text-red-200">
          {erro}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
        {/* CARRO */}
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
          <div className="px-4 py-2.5 border-t border-border/40 flex items-center justify-between text-[10px] font-mono text-muted-foreground">
            <span>
              padrão <strong className="text-foreground">{padrao.nome}</strong> · {padrao.descricao}
            </span>
            <span>arte do acervo APEX · pneu e carbono nunca recebem tinta</span>
          </div>
        </div>

        {/* CONTROLES */}
        <div className="space-y-3">
          {/* PADRÕES */}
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

          {/* CORES */}
          <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden">
            <div className="px-4 py-2.5 border-b border-border/40 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-primary" />
              <span className="text-[11px] font-black uppercase tracking-wider">
                Cores da equipe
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
                As cores são suas e ficam: trocar de padrão reorganiza essas três, nunca apaga.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
