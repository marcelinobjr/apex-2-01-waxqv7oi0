import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Camera,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Trophy,
  Users,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PistaFisica } from '@/components/PistaFisica'
import { SemaforoLargada } from '@/components/race/SemaforoLargada'
import { SeletorDeModo, BarraInferior, type ModoCorrida } from '@/components/race/ControlesDosModos'
import type { CarroDesenhado, Livery } from '@/services/cenaCorrida'
import type { SnapshotCorrida } from '@/services/nucleoCorrida'
import { circuits, type Circuit } from '@/data/game'
import { buildCompetitorsList, simulateQualifying, simulateRace } from '@/services/raceEngine'
import { careerService, type CareerRecord } from '@/services/career'
import type { RaceDriverResult } from '@/services/raceEngine'
import type { AtributosDoPiloto } from '@/services/parametrosDoJogo'
import { prepararGridDoGp } from '@/services/carLiveryService'
import { assinaturaDeBuild, carregarManifesto } from '@/config/buildStamp'
import { formatarDiferenca } from '@/services/cameraAoVivo'

/**
 * CORRIDA 2D — LAYOUT GPRO (30/12/2026) · LIV-02 P1
 *
 * ORGANIZAÇÃO DA TELA, seguindo a referência funcional que o dono mandou, com a
 * identidade do APEX (escuro, mono nos números, ciano no destaque):
 *
 *   ┌──────────────────────────────────────────┬──────────────┐
 *   │  PISTA  (elemento principal, ocupa tudo) │ TELEMETRIA   │
 *   │                                          │ CLASSIFICAÇÃO│
 *   │                                          │ CARD PILOTO  │
 *   ├──────────────────────────────────────────┴──────────────┤
 *   │  NARRAÇÃO + TIMELINE                                     │
 *   └──────────────────────────────────────────────────────────┘
 *
 * PAINÉIS RECOLHÍVEIS: os dois laterais fecham com um botão, e o canvas cresce
 * para o espaço liberado — é o que faz "o circuito ocupar a maior parte da tela".
 *
 * TELA CHEIA: usa a Fullscreen API no container da corrida.
 *
 * RESPONSIVO: abaixo de 1024 px os painéis viram abas embaixo do canvas, e o
 * canvas ganha altura proporcional.
 *
 * DIAGNÓSTICO: oculto por padrão, abre por um botão pequeno (`DIAG`). Não ocupa
 * a interface do jogador.
 */

interface CarroDaVolta {
  driverId: string
  position: number
  gapToLeaderS: number
  lapTimeS: number
  compound: string
  status: string
}

interface Volta2D {
  carros: Array<{
    car: CarroDaVolta
    drv: { id: string; nome: string; sigla: string }
    res: RaceDriverResult
    teamId: string
    teamColor: string
  }>
}

export default function Corrida2DPage() {
  const navigate = useNavigate()
  const [circuito, setCircuito] = useState<Circuit | null>(null)
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [volta, setVolta] = useState<Volta2D | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [tocando, setTocando] = useState(false)
  const [velocidade, setVelocidade] = useState(1)
  const [idCircuito, setIdCircuito] = useState<string>('')
  const [tracejado, setTracejado] = useState<Array<[number, number]>>([])
  const [larguraPista, setLarguraPista] = useState(15)
  const [hud, setHud] = useState<CarroDesenhado[]>([])
  const [foco, setFoco] = useState(0)
  const [eventos, setEventos] = useState<Array<{ volta: number; texto: string; tipo: string }>>([])
  const [artes, setArtes] = useState<
    Record<string, { url: string; numero: string; tipo: string; origem: string }>
  >({})
  const [resumoArtes, setResumoArtes] = useState('')
  /** DYN-UX01B — modo de visualizacao. Padrao: transmissao (UXB-T01). */
  const [modo, setModo] = useState<ModoCorrida>('transmissao')
  /** Painel de fundo: no gerenciamento, qual aba esta aberta. */
  const [painel, setPainel] = useState<'nenhum' | 'classificacao' | 'pilotos' | 'narracao'>(
    'nenhum',
  )
  const [painelDir, setPainelDir] = useState(true)
  const [painelEsq, setPainelEsq] = useState(true)
  const [telaCheia, setTelaCheia] = useState(false)
  const [abaMovel, setAbaMovel] = useState<'telemetria' | 'classificacao' | 'card'>('classificacao')
  const [verDiag, setVerDiag] = useState(false)
  /**
   * DYN-UX01 — estado da largada para a FAIXA DO SEMÁFORO (fora do canvas).
   *
   * `null` = ainda não montou. `gridCompleto` é `null` porque o motor da cena
   * NÃO informa quando todos os 22 estão posicionados no grid: a fase `GRADE`
   * tem duração fixa (6 s em `largada.ts`) e não expõe a condição. Mostrar `true`
   * aqui seria inventar uma confirmação — fica registrado como pendência para a
   * DYN-04G (ver relatório).
   */
  /**
   * DYN-04B.1 — ÚLTIMO SNAPSHOT OFICIAL do núcleo esportivo.
   *
   * É a ÚNICA fonte de posição, classificação, velocidade, volta, cronometragem
   * e gap. O `hud` que `avancar()` devolve fica só para apresentação (cor, sigla,
   * arte). Sem este estado a tela recalcularia classificação por conta própria —
   * que é a segunda fonte que a rodada veio eliminar.
   */
  const [oficial, setOficial] = useState<SnapshotCorrida | null>(null)
  const [estadoLargada, setEstadoLargada] = useState<{
    fase: 'APRESENTACAO' | 'GRADE' | 'LUZES' | 'CORRIDA'
    luzes: number
    faltaApresentacaoS: number | null
    etapaApresentacao: string | null
    /** DYN-UX01B — medição REAL do grid, vinda do estado físico da cena. */
    grid: { posicionados: number; total: number; todosPosicionados: boolean } | null
  } | null>(null)
  const boxRef = useRef<HTMLDivElement | null>(null)

  // VIS-T08 — a versão no rodapé vem do MANIFESTO, não de constante antiga.
  useEffect(() => {
    void carregarManifesto()
  }, [])

  // ------------------------------------------------- tecla C troca a câmera
  useEffect(() => {
    const aoTeclar = (ev: KeyboardEvent) => {
      const alvo = ev.target as HTMLElement | null
      const digitando =
        alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.isContentEditable)
      if (digitando) return
      if (ev.key === 'c' || ev.key === 'C') setFoco((f) => (f === 0 ? 1 : 0))
      if (ev.key === 'f' || ev.key === 'F') void alternarTelaCheia()
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [telaCheia])

  async function alternarTelaCheia() {
    try {
      if (!document.fullscreenElement) {
        await boxRef.current?.requestFullscreen()
        setTelaCheia(true)
      } else {
        await document.exitFullscreen()
        setTelaCheia(false)
      }
    } catch {
      setTelaCheia((v) => !v)
    }
  }

  // ---------------------------------------------------------------- carregar
  useEffect(() => {
    let ativo = true
    const montar = async () => {
      try {
        setCarregando(true)
        setErro(null)
        const car = await careerService.getActiveCareer()
        if (!car) {
          throw new Error(
            'Não há carreira ativa nesta conta. A corrida 2D usa os pilotos e equipes da carreira.',
          )
        }
        const circ = circuits.find((c) => String(c.id) === String(idCircuito)) || circuits[20]
        if (!ativo) return
        setCareer(car)
        setCircuito(circ)
        setIdCircuito(String(circ.id))

        const meta = await fetch(import.meta.env.BASE_URL + 'pistas-meta.json').then((r) =>
          r.json(),
        )
        const info = (
          meta as Array<{ id: string; svg: string; mpp: number; largura_m: number }>
        ).find((m) => m.id === String(circ.id))
        if (!info) throw new Error(`O circuito ${circ.id} não está na lista de pistas.`)
        setLarguraPista(info.largura_m || 15)

        const svgUrl = `https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/APEX2_circuitos_43/circuitos/svg/${info.svg}`
        const texto = await fetch(svgUrl).then((r) => r.text())
        const doc = new DOMParser().parseFromString(texto, 'image/svg+xml')
        const track = doc.querySelector('path#track') || doc.querySelector('path')
        const d = track?.getAttribute('d') || ''
        if (!d) throw new Error('O traçado do circuito não foi encontrado no SVG.')

        const ns = 'http://www.w3.org/2000/svg'
        const host = document.createElement('div')
        host.setAttribute('aria-hidden', 'true')
        host.style.cssText =
          'position:absolute;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none'
        const svg = document.createElementNS(ns, 'svg')
        const path = document.createElementNS(ns, 'path')
        path.setAttribute('d', d)
        svg.appendChild(path)
        host.appendChild(svg)
        document.body.appendChild(host)
        let pontos: Array<[number, number]> = []
        try {
          const totalPx = path.getTotalLength()
          const mpp = info.mpp
          const passoPx = Math.max(0.4, 3 / mpp)
          const n = Math.max(64, Math.round(totalPx / passoPx))
          for (let i = 0; i < n; i++) {
            const p = path.getPointAtLength((i / n) * totalPx)
            pontos.push([p.x * mpp, p.y * mpp])
          }
        } finally {
          host.remove()
        }
        if (pontos.length < 8) throw new Error('O traçado do circuito ficou vazio.')
        const cx = pontos.reduce((s, p) => s + p[0], 0) / pontos.length
        const cy = pontos.reduce((s, p) => s + p[1], 0) / pontos.length
        pontos = pontos.map(([x, y]) => [x - cx, y - cy] as [number, number])
        setTracejado(pontos)

        const competidores = buildCompetitorsList(car, [], null)
        const seed = `${car.master_seed || 'APEX'}_2D_${circ.id}_${car.current_year || 2026}`
        const quali = simulateQualifying(competidores, circ, seed)
        const corrida = simulateRace(competidores, quali.startingGrid, circ, seed)
        const resultados = [...corrida.results].sort((a, b) => a.position - b.position)

        const montada: Volta2D = {
          carros: resultados.map((r) => ({
            car: {
              driverId: r.driverId,
              position: r.position,
              gapToLeaderS: r.gapToWinnerS || 0,
              lapTimeS: circ.tempoVoltaRefS || 85,
              compound: 'MEDIUM',
              status: r.status || 'RUNNING',
            },
            drv: {
              id: r.driverId,
              nome: r.driverName,
              sigla: r.driverShort || r.driverId.slice(0, 3).toUpperCase(),
            },
            res: r,
            teamId: r.teamId,
            teamColor: r.teamColor,
          })),
        }
        if (!ativo) return
        setVolta(montada)

        const lista = await prepararGridDoGp({
          circuitId: String(circ.id),
          carros: resultados.map((r) => ({ driverId: r.driverId, teamId: r.teamId })),
          contexto: 'corrida',
        })
        if (!ativo) return
        const mapa: Record<string, { url: string; numero: string; tipo: string; origem: string }> =
          {}
        for (const item of lista) {
          mapa[item.driverId] = {
            url: item.url,
            numero: item.numero,
            tipo: item.tipo,
            origem: item.origem,
          }
        }
        setArtes(mapa)
        const especiais = lista.filter((l) => l.tipo === 'ESPECIAL').length
        setResumoArtes(`${lista.length}/${resultados.length} artes · ${especiais} especial(is)`)
      } catch (e) {
        if (ativo) setErro(e instanceof Error ? e.message : 'Falha ao montar a corrida.')
      } finally {
        if (ativo) setCarregando(false)
      }
    }
    montar()
    return () => {
      ativo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idCircuito])

  const pilotosDoJogador = useMemo(() => {
    const cfg = career?.teams_config_frozen?.find((tc) => tc.teamId === career?.managed_team_id)
    return [cfg?.driver1Id, cfg?.driver2Id].filter(Boolean) as string[]
  }, [career])

  const carrosDaPista = useMemo(() => {
    if (!volta) return []
    const todos = volta.carros
    const daEquipe = todos.filter((c) => pilotosDoJogador.includes(c.car.driverId))
    const outros = todos.filter((c) => !pilotosDoJogador.includes(c.car.driverId))
    const escolhidos = daEquipe.length >= 2 ? daEquipe.slice(0, 2) : todos.slice(0, 2)
    const ordenados = [...escolhidos, ...outros]
    const lider = [...todos].sort((a, b) => a.car.position - b.car.position)[0]

    return ordenados.map((c, idx) => {
      const r = c.res as RaceDriverResult & {
        racePace?: number
        consistency?: number
        tyreManagement?: number
        wetWeather?: number
        overtaking?: number
      }
      const atributos: AtributosDoPiloto = {
        racePace: r.racePace,
        consistency: r.consistency,
        tyreManagement: r.tyreManagement,
        wetWeather: r.wetWeather,
        overtaking: r.overtaking,
      }
      const arte = artes[c.car.driverId]
      const ehJogador = pilotosDoJogador.includes(c.car.driverId)
      // TRAJETORIA-01 — o pacote técnico do CARRO vai junto.
      // `buildCompetitorsList` já traz `aeroDownforce` e `cockpitTechnicals`; aqui
      // eles passam para a cena, que é onde a linha de corrida é decidida. Sem
      // isto `linhaDoPiloto` recebe tudo nulo e cai nos padrões (80 para todos),
      // e o pelotão volta a fazer a mesma linha.
      const tecnico = c.res as RaceDriverResult & {
        aeroDownforce?: number
        cockpitTechnicals?: Record<string, number>
      }
      const gripDoCockpit = tecnico.cockpitTechnicals?.mechanicalGrip
      const aeroEfDoCockpit = tecnico.cockpitTechnicals?.aeroEfficiency
      // DYN-04C.2 §3.3 — a EQUIPE vai junto: é ela que define a vaga no pit lane.
      // Sem este campo todos os 22 carros paravam na vaga do jogador, e a
      // medição em coordenadas físicas flagrou 4 carros na mesma vaga.
      const numeroDaEquipe = Number(
        String(c.teamId || '')
          .replace(/\D/g, '')
          .slice(-2) || c.car.position + 10,
      )
      const equipeDoGrid = Number.isFinite(numeroDaEquipe)
        ? Math.max(11, Math.min(33, numeroDaEquipe))
        : 11
      return {
        driverId: c.car.driverId,
        sigla: c.res.driverShort || c.drv.sigla,
        nome: c.drv.nome,
        cor: c.teamColor || '#8b93a7',
        livery: (ehJogador && idx === 1 ? 'audi' : 'equipe') as Livery,
        arte: arte?.url,
        numero: arte?.numero,
        composto: idx === 0 ? ('SOFT' as const) : ('MEDIUM' as const),
        // A `linha` daqui NÃO é mais usada para decidir: a cena calcula a própria
        // com `linhaDoPiloto`. Fica só como valor inicial declarado.
        linha: 'PADRAO' as const,
        gapS: Math.max(0, (c.car.gapToLeaderS || 0) - (lider?.car.gapToLeaderS || 0)),
        atributos,
        aeroDownforce: tecnico.aeroDownforce,
        mechanicalGrip: gripDoCockpit,
        aeroEfficiency: aeroEfDoCockpit,
        equipe: equipeDoGrid,
      }
    })
  }, [volta, pilotosDoJogador, artes])

  /**
   * DYN-04B.1 — A CLASSIFICAÇÃO VEM DO SNAPSHOT OFICIAL, NÃO DO HUD.
   *
   * Antes: `hud` (a lista que `avancar()` devolve) era ordenada por `posicao`
   * calculada no próprio retorno do motor — uma segunda fonte de classificação.
   * Agora a ordem, a posição, a volta e o gap vêm do núcleo (`SnapshotCorrida`),
   * que é o dono dessas grandezas (§5 da DYN-04A e §2 desta rodada).
   *
   * O `hud` continua existindo para o que é puramente de APRESENTAÇÃO (cor,
   * sigla, arte). Posição e gap não saem mais dele.
   */
  const classificacaoOficial = useMemo(() => {
    if (!oficial) return []
    return [...oficial.carros].sort((a, b) => a.posicao - b.posicao)
  }, [oficial])

  const classificacao = useMemo(() => {
    if (classificacaoOficial.length > 0) {
      // Projeta o oficial no formato que a tela já desenha.
      return classificacaoOficial.map((c) => {
        const doHud = hud.find((h) => h.driverId === c.driverId)
        return {
          driverId: c.driverId,
          posicao: c.posicao,
          sigla: doHud?.sigla ?? c.driverId,
          cor: doHud?.cor ?? '#8b93a7',
          velKmh: c.vKmh,
          desgastePct: c.pneu.desgastePct,
          gapLiderS: c.gapLiderS ?? 0,
          voltas: c.voltasCompletadas,
          intervaloFrenteS: c.intervaloFrenteS,
          temperaturaPneuC: c.pneu.temperaturaC,
          mu: doHud?.mu ?? 0,
          noBox: c.estado === 'NO_BOX' || c.estado === 'NA_VIA_DE_BOX',
          faseBox: doHud?.faseBox,
          progressoBox: doHud?.progressoBox ?? 0,
          trajetoria: c.trajetoria,
        }
      })
    }
    // Antes da primeira publicação do núcleo, mantém o caminho antigo.
    return hud.length > 0 ? [...hud].sort((a, b) => a.posicao - b.posicao) : []
  }, [classificacaoOficial, hud])

  // A1 — A CÂMERA É DO PILOTO, NÃO DA POSIÇÃO.
  // `foco` continua sendo o índice (conveniência de desenho), mas quem manda é
  // `focoDriverId`. Sem isso, ser ultrapassado trocava o carro seguido.
  const [focoDriverId, setFocoDriverId] = useState<string | null>(null)
  const [avisoAbandono, setAvisoAbandono] = useState<string | null>(null)
  const seguirPiloto = (driverId: string) => setFocoDriverId(driverId)

  const pilotoDoFoco = carrosDaPista.find((c) => c.driverId === focoDriverId) || carrosDaPista[foco]
  const hudDoFoco = classificacao.find((c) => c.driverId === pilotoDoFoco?.driverId)
  const siglaDoFoco = pilotoDoFoco?.sigla || `P${foco + 1}`

  /**
   * DYN-F07 §5 — A ALTURA DO CANVAS NO CELULAR.
   *
   * O dono pediu: "corrida e classificação visíveis juntas, sem rolar."
   *
   * MEDIDO: com 620 px de canvas (o valor do desktop com um painel aberto),
   * num celular de 390x844 o canvas sozinho ocupa 73% da altura útil depois do
   * cabeçalho e da barra do navegador (~700 px). Sobram ~80 px para a
   * classificação — que tem 22 linhas. Não cabe; o jogador rolava a página.
   *
   * A conta certa, de baixo para cima: a classificação compacta no celular
   * precisa de 22 linhas × 15 px = 330 px, mais o cabeçalho dela. Com ~700 px
   * úteis, o canvas cabe em ~340 px e os dois aparecem juntos.
   *
   * No desktop nada muda: 520/620 continua valendo, porque lá há largura para
   * os três painéis lado a lado.
   */
  const [alturaCanvas, setAlturaCanvas] = useState(painelDir && painelEsq ? 520 : 620)
  useEffect(() => {
    const medir = () => {
      const w = window.innerWidth
      if (w < 768) {
        // celular: deixa a classificação caber sem rolar
        const hUtil = window.innerHeight - 90 // cabeçalho + barra do navegador
        // 22 linhas compactas a 15 px + título da aba ≈ 350 px
        const sobraParaClassificacao = 350
        setAlturaCanvas(Math.max(240, Math.min(420, hUtil - sobraParaClassificacao)))
      } else if (w < 1100) {
        setAlturaCanvas(painelDir && painelEsq ? 420 : 480)
      } else {
        setAlturaCanvas(painelDir && painelEsq ? 520 : 620)
      }
    }
    medir()
    window.addEventListener('resize', medir)
    return () => window.removeEventListener('resize', medir)
  }, [painelDir, painelEsq])

  return (
    <div ref={boxRef} className="space-y-3 animate-in fade-in pb-8">
      {/* ==================== BARRA SUPERIOR COMPACTA ==================== */}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" className="gap-1 px-2" onClick={() => navigate(-1)}>
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div className="min-w-0">
          <h1 className="text-lg font-black tracking-tight flex items-center gap-2 truncate">
            <Trophy className="w-5 h-5 text-primary shrink-0" />
            {circuito?.nome || 'Circuito'}
          </h1>
          <p className="text-[10px] font-mono text-muted-foreground truncate">
            {carrosDaPista.length} carros · {resumoArtes || 'artes…'} ·{' '}
            <span className="text-cyan-400">{siglaDoFoco}</span>
          </p>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <SeletorDeModo modo={modo} aoMudar={setModo} />
          <select
            value={idCircuito}
            onChange={(e) => setIdCircuito(e.target.value)}
            className="h-8 max-w-[150px] rounded-lg border border-border/50 bg-black/40 px-2 text-[11px] font-mono"
            title="Circuito"
          >
            {circuits.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.nome}
              </option>
            ))}
          </select>
          {/* CONTROLES DE VELOCIDADE */}
          <div className="flex gap-0.5 rounded-lg border border-border/50 bg-black/40 p-0.5">
            {[1, 2, 4].map((v) => (
              <button
                key={v}
                onClick={() => setVelocidade(v)}
                className={`h-7 w-8 rounded font-mono text-[11px] font-bold ${
                  velocidade === v ? 'bg-primary text-primary-foreground' : 'text-slate-300'
                }`}
              >
                {v}x
              </button>
            ))}
          </div>
          {/* ALTERNÂNCIA DE CÂMERA */}
          <Button
            size="sm"
            variant="outline"
            className="h-8 gap-1 px-2"
            onClick={() => setFoco((f) => (f === 0 ? 1 : 0))}
            title="Alternar a câmera (tecla C)"
          >
            <Camera className="w-3.5 h-3.5" />
            <span className="font-mono text-[11px]">{foco + 1}</span>
          </Button>
          <Button
            size="sm"
            className="h-8 gap-1 px-2.5 font-bold"
            disabled={carregando || tracejado.length === 0}
            onClick={() => setTocando((t) => !t)}
          >
            {tocando ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span className="text-[11px]">{tocando ? 'Pausar' : 'Correr'}</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 px-2"
            onClick={() => window.location.reload()}
            title="Do início"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 px-2"
            onClick={() => void alternarTelaCheia()}
            title="Tela cheia (tecla F)"
          >
            {telaCheia ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </Button>
          <Button
            size="sm"
            variant={verDiag ? 'default' : 'outline'}
            className="h-8 px-2 font-mono text-[9px]"
            onClick={() => setVerDiag((v) => !v)}
            title="Diagnóstico técnico"
          >
            DIAG
          </Button>
        </div>
      </div>

      {erro && (
        <div className="rounded-xl border border-red-500/50 bg-red-950/60 p-3 text-xs font-mono text-red-200">
          {erro}
        </div>
      )}

      {/* A1 — AVISO DE ABANDONO DO PILOTO SEGUIDO */}
      {avisoAbandono && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/50 bg-amber-950/60 px-3 py-2 text-[11px] font-mono text-amber-200">
          <span className="font-black">{avisoAbandono}</span>
          <span>abandonou — a câmera foi para o carro mais próximo na classificação.</span>
        </div>
      )}

      {carregando && (
        <div className="rounded-xl border border-border/40 bg-card/40 p-10 text-center text-xs font-mono text-muted-foreground">
          Preparando o traçado, a física e as artes do GP…
        </div>
      )}

      {!carregando && !erro && circuito && tracejado.length > 0 && (
        <>
          {/* ======================= ÁREA PRINCIPAL ======================= */}
          <div className="flex flex-col gap-3 lg:flex-row">
            {/* ---- PAINEL ESQUERDO: TELEMETRIA (recolhível) ---- */}
            <div
              className={
                modo === 'transmissao'
                  ? 'hidden'
                  : `hidden shrink-0 lg:block transition-all duration-200 ${
                      painelEsq ? 'w-[190px]' : 'w-7'
                    }`
              }
            >
              {painelEsq ? (
                <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden">
                  <div className="flex items-center justify-between px-2 py-1.5 border-b border-border/40">
                    <span className="text-[10px] font-black uppercase tracking-wider flex items-center gap-1">
                      <Gauge className="w-3 h-3 text-primary" /> Telemetria
                    </span>
                    <button
                      onClick={() => setPainelEsq(false)}
                      className="text-muted-foreground hover:text-foreground"
                      title="Recolher"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="divide-y divide-border/20">
                    {hud.map((c, i) => (
                      <div
                        key={c.driverId}
                        className={`px-2 py-1.5 text-[10px] font-mono ${
                          i === foco ? 'bg-cyan-400/10 border-l-2 border-cyan-400' : ''
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-sm" style={{ background: c.cor }} />
                          <span className="font-black flex-1 truncate">{c.sigla}</span>
                          <span className="text-slate-400">{Math.round(c.velKmh)}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-x-1 text-[9px] text-muted-foreground mt-0.5">
                          <span>pneu {Math.round(c.desgastePct)}%</span>
                          <span>μ{c.mu.toFixed(2)}</span>
                        </div>
                        {c.noBox && (
                          <div className="text-[9px] text-cyan-300 font-bold">
                            BOX {c.faseBox || ''} {Math.round(c.progressoBox * 100)}%
                          </div>
                        )}
                      </div>
                    ))}
                    {hud.length === 0 && (
                      <div className="px-2 py-3 text-[10px] font-mono text-muted-foreground">
                        Aperte Correr.
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => setPainelEsq(true)}
                  className="h-full w-7 rounded-lg border border-border/50 bg-card/40 text-muted-foreground hover:text-foreground flex items-center justify-center"
                  title="Abrir telemetria"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* ---- CENTRO: A PISTA (elemento principal) ---- */}
            <div className="min-w-0 flex-1">
              {estadoLargada && (
                <SemaforoLargada
                  fase={estadoLargada.fase}
                  luzes={estadoLargada.luzes}
                  grid={estadoLargada.grid}
                  faltaApresentacaoS={estadoLargada.faltaApresentacaoS}
                  etapaApresentacao={estadoLargada.etapaApresentacao}
                  circuitoNome={circuito?.nome}
                  className="mb-1.5"
                />
              )}
              <PistaFisica
                circuit={circuito}
                circuitoId={String(circuito.id)}
                pontos={tracejado}
                larguraM={larguraPista}
                pilotos={carrosDaPista}
                alturaPx={alturaCanvas}
                tocando={tocando}
                velocidadeTela={velocidade}
                totalVoltas={circuito.voltas || 71}
                aoAtualizar={setHud}
                aoNarrar={setEventos}
                foco={foco}
                focoDriverId={focoDriverId}
                aoAvisarAbandono={(nome) => {
                  setAvisoAbandono(nome)
                  setFocoDriverId(null)
                  window.setTimeout(() => setAvisoAbandono(null), 6000)
                }}
                aoTrocarFoco={() => setFoco((f) => (f === 0 ? 1 : 0))}
                mostrarDiagnostico={verDiag && modo === 'engenharia'}
                aoEstadoDaLargada={setEstadoLargada}
                aoEstadoOficial={setOficial}
              />

              {/* DYN-UX01B — A BARRA INFERIOR (pausa, 1x/2x/4x, camera, paineis). */}
              <BarraInferior
                className="mt-1.5"
                sigla={siglaDoFoco}
                posicao={hudDoFoco?.posicao ?? null}
                velKmh={hudDoFoco?.velKmh ?? null}
                tocando={tocando}
                velocidade={velocidade}
                aoAlternarPausa={() => setTocando((t) => !t)}
                aoMudarVelocidade={setVelocidade}
                aoTrocarCamera={() => setFoco((f) => (f === 0 ? 1 : 0))}
                aoMaisControles={() => setPainel('classificacao')}
                aoMenosControles={() => setPainel('nenhum')}
                painelAberto={painel !== 'nenhum'}
              />

              {/* ---- NARRAÇÃO + TIMELINE (embaixo) ---- */}
              <div
                className={`mt-2 rounded-2xl border border-border/50 bg-black/60 px-3 py-2 ${
                  modo === 'transmissao' ? 'hidden' : ''
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[9px] font-mono uppercase tracking-widest text-muted-foreground">
                    Narração
                  </span>
                  <span className="text-[9px] font-mono text-cyan-400">
                    {eventos.length > 0 ? `volta ${eventos[eventos.length - 1].volta}` : '—'}
                  </span>
                </div>
                {eventos.length === 0 ? (
                  <div className="text-[11px] font-mono text-muted-foreground">
                    Aperte Correr: a narração aparece na disputa, no box e na largada.
                  </div>
                ) : (
                  <div className="space-y-0.5 max-h-[90px] overflow-y-auto">
                    {eventos.map((e, i) => (
                      <div
                        key={`${e.volta}-${i}`}
                        className="text-[11px] font-mono leading-snug cursor-default"
                        style={{ opacity: i === eventos.length - 1 ? 1 : 0.5 }}
                        title={`Volta ${e.volta}`}
                      >
                        <span className="text-cyan-400 font-bold">V{e.volta}</span>{' '}
                        <span className="text-slate-200">{e.texto}</span>
                      </div>
                    ))}
                  </div>
                )}
                {/* LINHA DO TEMPO — marca de cada volta com evento */}
                <div className="mt-1.5 flex items-center gap-0.5 h-2">
                  {Array.from({ length: Math.max(1, Math.min(70, circuito.voltas || 70)) }).map(
                    (_, i) => {
                      const temEvento = eventos.some((e) => e.volta === i + 1)
                      return (
                        <span
                          key={i}
                          className={`h-full flex-1 rounded-sm ${
                            temEvento ? 'bg-cyan-400' : 'bg-white/10'
                          }`}
                        />
                      )
                    },
                  )}
                </div>
              </div>
            </div>

            {/* ---- PAINEL DIREITO: CLASSIFICAÇÃO + CARD (recolhível) ---- */}
            <div
              className={
                modo === 'transmissao'
                  ? 'hidden'
                  : `hidden shrink-0 lg:block transition-all duration-200 ${
                      painelDir ? 'w-[250px]' : 'w-7'
                    }`
              }
            >
              {painelDir ? (
                <div className="space-y-2">
                  {/* CARD DINÂMICO DO PILOTO */}
                  <div className="rounded-2xl border border-cyan-400/30 bg-gradient-to-b from-cyan-500/10 to-transparent backdrop-blur p-2.5">
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="text-[9px] font-mono uppercase tracking-widest text-cyan-300">
                          câmera {foco + 1}
                        </div>
                        <div className="text-sm font-black leading-none mt-0.5">{siglaDoFoco}</div>
                        <div className="text-[10px] font-mono text-muted-foreground truncate max-w-[140px]">
                          {pilotoDoFoco?.nome || '—'}
                        </div>
                      </div>
                      <button
                        onClick={() => setPainelDir(false)}
                        className="text-muted-foreground hover:text-foreground"
                        title="Recolher"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {hudDoFoco && (
                      <div className="grid grid-cols-3 gap-1 mt-2 text-[10px] font-mono">
                        <div>
                          <div className="text-muted-foreground text-[8px]">km/h</div>
                          <div className="font-bold">{Math.round(hudDoFoco.velKmh)}</div>
                        </div>
                        <div>
                          <div className="text-muted-foreground text-[8px]">pneu</div>
                          <div
                            className="font-bold"
                            style={{
                              color:
                                hudDoFoco.desgastePct > 88
                                  ? '#f25f5c'
                                  : hudDoFoco.desgastePct > 60
                                    ? '#f4a259'
                                    : '#69c779',
                            }}
                          >
                            {Math.round(hudDoFoco.desgastePct)}%
                          </div>
                        </div>
                        <div>
                          <div className="text-muted-foreground text-[8px]">pos</div>
                          <div className="font-bold">{hudDoFoco.posicao}º</div>
                        </div>
                      </div>
                    )}
                    <button
                      onClick={() => setFoco((f) => (f === 0 ? 1 : 0))}
                      className="mt-2 w-full rounded-lg border border-cyan-400/40 bg-cyan-500/10 py-1 text-[10px] font-mono font-bold text-cyan-300 hover:bg-cyan-500/20"
                    >
                      trocar câmera (C)
                    </button>
                  </div>

                  {/* CLASSIFICAÇÃO */}
                  <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden">
                    <div className="px-2.5 py-1.5 border-b border-border/40 flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider flex items-center gap-1">
                        <Users className="w-3 h-3 text-primary" /> Classificação
                      </span>
                      <span className="text-[9px] font-mono text-muted-foreground">
                        {tocando ? 'ao vivo' : 'grid'}
                      </span>
                    </div>
                    <div className="max-h-[300px] overflow-y-auto divide-y divide-border/20">
                      {classificacao.map((c) => {
                        const arte = artes[c.driverId]
                        const daEquipe = pilotosDoJogador.includes(c.driverId)
                        const ehFoco = c.driverId === pilotoDoFoco?.driverId
                        return (
                          <button
                            key={c.driverId}
                            onClick={() => {
                              seguirPiloto(c.driverId)
                              const idx = carrosDaPista.findIndex((p) => p.driverId === c.driverId)
                              if (idx >= 0) setFoco(idx)
                            }}
                            title="Seguir este piloto na câmera"
                            className={`w-full px-2 py-1 text-[10px] font-mono flex items-center gap-1.5 text-left ${
                              ehFoco ? 'bg-cyan-400/10' : 'hover:bg-white/5'
                            }`}
                          >
                            <span className="w-4 text-right text-slate-500">{c.posicao}</span>
                            <span
                              className="w-1.5 h-1.5 rounded-sm"
                              style={{ background: c.cor }}
                            />
                            <span className={`flex-1 truncate ${daEquipe ? 'font-black' : ''}`}>
                              {c.sigla}
                              {arte?.numero && (
                                <span className="text-slate-500"> #{arte.numero}</span>
                              )}
                            </span>
                            <span
                              className="w-9 text-right text-[9px] text-cyan-300/90"
                              title="Diferença para o líder"
                            >
                              {formatarDiferenca(c.gapLiderS)}
                            </span>
                            <span
                              className="w-7 text-right"
                              style={{
                                color:
                                  c.desgastePct > 88
                                    ? '#f25f5c'
                                    : c.desgastePct > 60
                                      ? '#f4a259'
                                      : '#69c779',
                              }}
                            >
                              {Math.round(c.desgastePct)}%
                            </span>
                          </button>
                        )
                      })}
                      {classificacao.length === 0 && (
                        <div className="px-2 py-3 text-[10px] font-mono text-muted-foreground">
                          Aperte Correr para os {carrosDaPista.length} carros saírem.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => setPainelDir(true)}
                  className="h-full w-7 rounded-lg border border-border/50 bg-card/40 text-muted-foreground hover:text-foreground flex items-center justify-center"
                  title="Abrir classificação"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* ============ VERSÃO MOBILE: abas abaixo do canvas ============ */}
          <div
            className={`rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden ${
              modo === 'transmissao' ? 'hidden' : 'lg:hidden'
            }`}
          >
            <div className="flex border-b border-border/40">
              {(['classificacao', 'telemetria', 'card'] as const).map((aba) => (
                <button
                  key={aba}
                  onClick={() => setAbaMovel(aba)}
                  className={`flex-1 py-1.5 text-[10px] font-mono uppercase tracking-wide ${
                    abaMovel === aba ? 'bg-cyan-400/15 text-cyan-300' : 'text-muted-foreground'
                  }`}
                >
                  {aba === 'classificacao'
                    ? 'Classif.'
                    : aba === 'telemetria'
                      ? 'Telemetria'
                      : 'Piloto'}
                </button>
              ))}
            </div>
            <div className="max-h-[220px] overflow-y-auto">
              {abaMovel === 'classificacao' &&
                classificacao.map((c) => (
                  <button
                    key={c.driverId}
                    onClick={() => {
                      seguirPiloto(c.driverId)
                      const idx = carrosDaPista.findIndex((p) => p.driverId === c.driverId)
                      if (idx >= 0) setFoco(idx)
                    }}
                    className="w-full px-2 py-1 text-[10px] font-mono flex items-center gap-1.5 border-b border-border/20 text-left"
                  >
                    <span className="w-4 text-right text-slate-500">{c.posicao}</span>
                    <span className="w-1.5 h-1.5 rounded-sm" style={{ background: c.cor }} />
                    <span className="flex-1 truncate">{c.sigla}</span>
                    <span className="text-slate-400">{Math.round(c.velKmh)}</span>
                    <span className="w-7 text-right">{Math.round(c.desgastePct)}%</span>
                    <span className="w-9 text-right text-[9px] text-cyan-300/90">
                      {formatarDiferenca(c.gapLiderS)}
                    </span>
                  </button>
                ))}
              {abaMovel === 'telemetria' &&
                hud.map((c) => (
                  <div
                    key={c.driverId}
                    className="px-2 py-1 text-[10px] font-mono flex items-center gap-1.5 border-b border-border/20"
                  >
                    <span className="font-bold flex-1">{c.sigla}</span>
                    <span>{Math.round(c.velKmh)} km/h</span>
                    <span>μ{c.mu.toFixed(2)}</span>
                    <span>{c.temperaturaPneuC.toFixed(0)}°</span>
                  </div>
                ))}
              {abaMovel === 'card' && (
                <div className="p-2 text-[10px] font-mono">
                  <div className="font-black text-sm">{siglaDoFoco}</div>
                  <div className="text-muted-foreground">{pilotoDoFoco?.nome}</div>
                  {hudDoFoco && (
                    <div className="mt-1">
                      {Math.round(hudDoFoco.velKmh)} km/h · pneu {Math.round(hudDoFoco.desgastePct)}
                      % · {hudDoFoco.posicao}º
                    </div>
                  )}
                  <button
                    onClick={() => setFoco((f) => (f === 0 ? 1 : 0))}
                    className="mt-1.5 w-full rounded-lg border border-cyan-400/40 py-1 text-cyan-300"
                  >
                    trocar câmera
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* ================== RODAPÉ: ASSINATURA DE BUILD ================== */}
          <div className="flex flex-wrap items-center justify-between gap-1 text-[9px] font-mono text-muted-foreground">
            <span>
              arte do GP 543×181 · bico à direita = ângulo da pista · box com trajeto próprio
            </span>
            <span className="text-slate-500" title="versão · commit · entrega (marca do bundle)">
              {assinaturaDeBuild()}
            </span>
          </div>
        </>
      )}
    </div>
  )
}
