import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Filter, Search, X, CheckCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  AlertCircle,
  ArrowRightLeft,
  Flag,
  Newspaper,
  RefreshCw,
  Sparkles,
  Trophy,
  UserMinus,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { careerService, type CareerRecord } from '@/services/career'
import {
  construirMapaNomes,
  construirMapaNomesDoLedger,
  normalizarTexto,
  ordenarEAgrupar,
  substituirIdsPorNomes,
  type CareerLedgerLike,
  type OrdemNoticias,
} from '@/lib/paddockNewsView'
import { parseJsonPossivelmenteBytes } from '@/lib/paddockNewsView'
import { Input } from '@/components/ui/input'

/**
 * PaddockNewsPage — APEX GP Manager 2.0
 * TICKET: NEWS-03 (13/11/2026)
 *
 * Página de notícias pedida pelo dono: "cadê as notícias, não achei" e "toda temporada nova
 * tem que surgir novos pilotos e isto tem que aparecer nas notícias, assim como aposentadorias
 * e transferências".
 *
 * As notícias são REGISTROS da coleção `paddock_news`, gravados pelo hook `paddock_news.js` a
 * partir de fatos do jogo (safras de novatos, aposentadorias, transferências e resultados de
 * GP homologados). Esta tela só lê e agrupa — não calcula notícia.
 *
 * O botão "Buscar notícias" chama o backfill: ele varre o que já aconteceu na carreira e cria
 * as notícias que faltam. É idempotente, então não duplica nada.
 */

interface NewsRecord {
  id: string
  season_year: number
  category: string
  news_type: string
  headline: string
  body?: string
  round_number?: number
  track_name?: string
  driver_id?: string
  driver_name?: string
  team_id?: string
  team_name?: string
  position?: number
  severity?: string
  published_at?: string
}

const TIPO_META: Record<string, { label: string; icon: React.ReactNode; classe: string }> = {
  ROOKIE_BATCH: {
    label: 'Novatos',
    icon: <Sparkles className="w-3.5 h-3.5" />,
    classe: 'border-violet-500/50 bg-violet-500/10 text-violet-300',
  },
  RETIREMENT: {
    label: 'Aposentadoria',
    icon: <UserMinus className="w-3.5 h-3.5" />,
    classe: 'border-slate-500/50 bg-slate-500/10 text-slate-300',
  },
  TRANSFER: {
    label: 'Transferência',
    icon: <ArrowRightLeft className="w-3.5 h-3.5" />,
    classe: 'border-cyan-500/50 bg-cyan-500/10 text-cyan-300',
  },
  ACADEMY_PROMOTION: {
    label: 'Promoção',
    icon: <Sparkles className="w-3.5 h-3.5" />,
    classe: 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300',
  },
  RACE_RESULT: {
    label: 'Corrida',
    icon: <Trophy className="w-3.5 h-3.5" />,
    classe: 'border-amber-500/50 bg-amber-500/10 text-amber-300',
  },
  FEEDER_RESULT: {
    label: 'Categorias de base',
    icon: <Flag className="w-3.5 h-3.5" />,
    classe: 'border-rose-500/50 bg-rose-500/10 text-rose-300',
  },
  SPRINT: {
    label: 'Sprint',
    icon: <Flag className="w-3.5 h-3.5" />,
    classe: 'border-orange-500/50 bg-orange-500/10 text-orange-300',
  },
  GENERAL: {
    label: 'Geral',
    icon: <Newspaper className="w-3.5 h-3.5" />,
    classe: 'border-border/60 bg-muted/20 text-muted-foreground',
  },
}

function formatarData(iso?: string): string {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })
  } catch {
    return ''
  }
}

/**
 * NEWS-FILTERS-01: rótulos e ordem canônica das categorias (coleção paddock_news,
 * campo `category`) e dos tipos (campo `news_type`). Categorias sem notícia ainda
 * não aparecem no filtro — a lista vem do que está gravado.
 */
const CATEGORIA_META: Record<string, string> = {
  F1: 'F1',
  F2: 'F2',
  F3: 'F3',
  ACADEMY: 'Academy',
  GERAL: 'Geral',
}

const CATEGORIA_ORDEM = ['F1', 'F2', 'F3', 'ACADEMY', 'GERAL']

const TIPO_LABEL: Record<string, string> = {
  ROOKIE_BATCH: 'Novatos',
  RETIREMENT: 'Aposentadoria',
  TRANSFER: 'Transferência',
  ACADEMY_PROMOTION: 'Promoção',
  RACE_RESULT: 'Corrida',
  FEEDER_RESULT: 'Categorias de base',
  SPRINT: 'Sprint',
  GENERAL: 'Geral',
}

const TIPO_ORDEM = [
  'RACE_RESULT',
  'SPRINT',
  'TRANSFER',
  'ROOKIE_BATCH',
  'RETIREMENT',
  'ACADEMY_PROMOTION',
  'FEEDER_RESULT',
  'GENERAL',
]

/**
 * NEWS-FILTERS-01: opções especiais do filtro de etapa. `ULTIMA` seleciona
 * dinamicamente a rodada mais recente que tem notícia publicada.
 */
const ETAPA_VALOR_ULTIMA = 'ultima'

/**
 * DRIVER-NAME-03: `contracts_ledger` pode chegar como objeto, string JSON ou
 * bytes (defeito do PocketBase — ver NEWS-BYTES-01). Normaliza antes de
 * alimentar o mapa de nomes.
 */
function lerLedgerDeContractsLedger(bruto: unknown): CareerLedgerLike | null {
  return parseJsonPossivelmenteBytes<CareerLedgerLike>(bruto)
}

/**
 * DRIVER-NAME-03: subconjunto de `career_state` que esta página lê. O campo
 * `contracts_ledger` é um JSON que pode chegar como objeto, string JSON ou bytes
 * (ver NEWS-BYTES-01) — tipado como `unknown` de propósito: a normalização das
 * três formas é responsabilidade exclusiva de `parseJsonPossivelmenteBytes`
 * (src/lib/paddockNewsView.ts), não do tipo.
 */
interface CareerStateNewsFields {
  id?: string
  news_last_seen_at?: string
  contracts_ledger?: unknown
}

export default function PaddockNewsPage() {
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [noticias, setNoticias] = useState<NewsRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [buscando, setBuscando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  // NEWS-UNREAD-01 (15/11/2026) — "NÃO VISTAS" PRECISA SOBREVIVER À ABERTURA.
  //
  // DEFEITO RELATADO PELO DONO: "está muito ruim de buscar as últimas notícias,
  // as novas". Medido: `career_state.news_last_seen_at` era gravado com
  // `new Date().toISOString()` TODA VEZ que a tela abria ou sincronizava. Como a
  // marca é um instante único para todas as notícias, qualquer notícia publicada
  // antes da última abertura virava "vista" — e o jogador não tinha como saber o
  // que era novo. A própria página apagava a informação que deveria mostrar.
  //
  // Correção: guardamos o instante de referência para calcular o que é novo, mas
  // SÓ avançamos a marca quando o jogador pede ("marcar tudo como visto"). Assim
  // "não vistas" passa a ser um estado real e persistente, não um efeito de tela.
  const [vistoAte, setVistoAte] = useState<string>('')
  const [marcando, setMarcando] = useState(false)

  // DRIVER-NAME-03 (19/11/2026): ledger da carreira lido só para EXIBIÇÃO —
  // nomeia ids que nenhuma notícia gravou (novatos gerados `gen_*`, ciclos de
  // vida, lesões). Nada aqui grava; o pior caso é o id seguir visível.
  const [ledgerCarregado, setLedgerCarregado] = useState<CareerLedgerLike | null>(null)

  // NEWS-FILTERS-01: estado dos filtros vive na URL (query params) para que um
  // link compartilhado abra a página já filtrada. Só a temporada fica fora —
  // as notícias já vêm filtradas por carreira.
  const [searchParams, setSearchParams] = useSearchParams()
  const filtroTemporada = searchParams.get('temporada') || 'todas'
  const filtroTipo = searchParams.get('tipo') || 'todos'
  const filtroCategoria = searchParams.get('categoria') || 'todas'
  const filtroEtapa = searchParams.get('etapa') || 'todas'
  const filtroPiloto = searchParams.get('piloto') || 'todos'
  // NEWS-UNREAD-01: 'novas' é o padrão — a tela abre mostrando o que é novo.
  const ordemParam = searchParams.get('ordem')
  const filtroOrdem = (
    ordemParam === 'ano' ? 'ano' : ordemParam === 'etapa' ? 'etapa' : 'novas'
  ) as OrdemNoticias
  const filtroCircuito = searchParams.get('circuito') || ''
  // NEWS-UNREAD-01: alterna a lista para "só não vistas".
  const filtroSoNovas = searchParams.get('novas') === '1'
  // NEWS-DETAILS-02: termo do circuito já normalizado, para o includes do filtro.
  const filtroCircuitoN = normalizarTexto(filtroCircuito)

  const setQueryParam = (chave: string, valor: string, padrao: string) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (!valor || valor === padrao) next.delete(chave)
        else next.set(chave, valor)
        return next
      },
      { replace: true },
    )
  }

  const setFiltroTemporada = (v: string) => setQueryParam('temporada', v, 'todas')
  const setFiltroTipo = (v: string) => setQueryParam('tipo', v, 'todos')
  const setFiltroCategoria = (v: string) => setQueryParam('categoria', v, 'todas')
  const setFiltroEtapa = (v: string) => setQueryParam('etapa', v, 'todas')
  const setFiltroPiloto = (v: string) => setQueryParam('piloto', v, 'todos')
  const setFiltroOrdem = (v: string) => setQueryParam('ordem', v, 'novas')
  const setFiltroCircuito = (v: string) => setQueryParam('circuito', v, '')

  const filtrosAtivos =
    (filtroTemporada !== 'todas' ? 1 : 0) +
    (filtroTipo !== 'todos' ? 1 : 0) +
    (filtroCategoria !== 'todas' ? 1 : 0) +
    (filtroEtapa !== 'todas' ? 1 : 0) +
    (filtroPiloto !== 'todos' ? 1 : 0) +
    (filtroCircuito ? 1 : 0)

  const limparFiltros = () => setSearchParams({}, { replace: true })

  const carregar = async (car: CareerRecord) => {
    try {
      const registros = await pb.collection('paddock_news').getFullList<NewsRecord>({
        filter: `career_id = "${car.id}"`,
        sort: '-published_at',
      })
      setNoticias(registros)
      setErro(null)
      // NEWS-UNREAD-01: lê a marca de "visto até" do estado da carreira.
      // Falha aqui não impede a lista de abrir: sem marca, tudo é tratado
      // como novo (melhor mostrar a mais do que esconder o que importa).
      try {
        const st = await pb
          .collection('career_state')
          .getFirstListItem<CareerStateNewsFields>(`career_id = "${car.id}"`)
        setVistoAte(st?.news_last_seen_at || '')
        // DRIVER-NAME-03 (19/11/2026): o ledger também nomeia ids que nenhuma
        // notícia gravou (novatos gerados `gen_*`). Falha aqui é inofensiva: o
        // mapa do feed e os nomes que o próprio fato traz seguem resolvendo.
        setLedgerCarregado(lerLedgerDeContractsLedger(st?.contracts_ledger))
      } catch {
        setVistoAte('')
      }
    } catch (err) {
      console.error('[PaddockNews] Falha ao carregar notícias:', err)
      setErro('Não foi possível carregar as notícias agora.')
    }
  }

  useEffect(() => {
    let ativo = true
    async function init() {
      try {
        const car = await careerService.getActiveCareer()
        if (!ativo) return
        setCareer(car)
        if (car) {
          // Abre já com o que existe (rápido) e, em seguida, publica o que faltar.
          await carregar(car)
          if (ativo) setLoading(false)
          void sincronizar(car, true)
          return
        }
      } finally {
        if (ativo) setLoading(false)
      }
    }
    init()
    return () => {
      ativo = false
    }
  }, [])

  // NEWS-AUTO-01: gera no servidor as notícias que faltam e recarrega a lista.
  // `silencioso` é usado na entrada da tela, para a lista já abrir completa sem
  // o jogador precisar clicar em nada. A rota é idempotente por source_key.
  const sincronizar = async (car: CareerRecord, silencioso = false) => {
    if (!silencioso) setBuscando(true)
    setErro(null)
    try {
      await pb.send('/backend/v1/paddock/sync', {
        method: 'POST',
        body: { career_id: car.id },
      })
      // NEWS-UNREAD-01: NÃO marcar como visto automaticamente.
      //
      // Antes, abrir a tela (ou apenas sincronizar) gravava
      // `news_last_seen_at = agora`, apagando a distinção entre nova e antiga
      // antes de o jogador ter chance de ver o que era novo. Agora a marca só
      // avança quando ele clica em "Marcar todas como vistas".
      await carregar(car)
    } catch (err) {
      console.error('[PaddockNews] Falha ao sincronizar notícias:', err)
      if (!silencioso) {
        setErro('Não foi possível buscar novas notícias. As já publicadas continuam aqui.')
      }
    } finally {
      if (!silencioso) setBuscando(false)
    }
  }

  const buscarNoticias = async () => {
    if (!career) return
    await sincronizar(career, false)
  }

  /**
   * NEWS-UNREAD-01: uma notícia é "nova" quando foi publicada depois da última
   * marca de leitura da carreira. Sem marca gravada, TUDO é novo — é o estado
   * correto para quem nunca abriu a tela, e evita esconder o que importa.
   */
  const ehNova = useCallback(
    (n: NewsRecord): boolean => {
      if (!vistoAte) return true
      const pub = String(n.published_at || '')
      if (!pub) return false
      // Comparação lexicográfica funciona para ISO-8601 (UTC, mesma largura).
      return pub > vistoAte
    },
    [vistoAte],
  )

  /** Quantas notícias estão por ver, dentro do escopo dos filtros atuais. */
  const totalNaoVistas = useMemo(() => noticias.filter(ehNova).length, [noticias, ehNova])

  /**
   * Marca tudo como visto — a única ação que avança a marca.
   * Grava o instante das notícias mais recentes (não "agora"), para que uma
   * notícia publicada entre o clique e a gravação continue sendo nova.
   */
  const marcarTudoComoVisto = async () => {
    if (!career || marcando) return
    setMarcando(true)
    try {
      const maisRecente = noticias.reduce(
        (max, n) => (String(n.published_at || '') > max ? String(n.published_at || '') : max),
        '',
      )
      const marco = maisRecente || new Date().toISOString()
      const st = await pb
        .collection('career_state')
        .getFirstListItem<{ id: string }>(`career_id = "${career.id}"`)
      await pb.collection('career_state').update(st.id, { news_last_seen_at: marco })
      setVistoAte(marco)
      // Avisa o menu para apagar a bolinha.
      window.dispatchEvent(new CustomEvent('apex:news-seen'))
      toast.success('Notícias marcadas como vistas.')
    } catch (err) {
      console.error('[PaddockNews] Falha ao marcar como visto:', err)
      toast.error('Não foi possível marcar como visto agora.')
    } finally {
      setMarcando(false)
    }
  }

  const temporadas = useMemo(() => {
    const set = new Set<number>()
    noticias.forEach((n) => set.add(n.season_year))
    return [...set].sort((a, b) => b - a)
  }, [noticias])

  /** NEWS-FILTERS-01: rodadas distintas com notícia (exclui geral, round 0), da mais recente para a mais antiga. */
  const etapas = useMemo(() => {
    const set = new Set<number>()
    noticias.forEach((n) => {
      if (n.round_number && n.round_number > 0) set.add(n.round_number)
    })
    return [...set].sort((a, b) => b - a)
  }, [noticias])

  const ultimaEtapa = etapas.length > 0 ? etapas[0] : null

  /**
   * NEWS-FILTERS-01: pilotos distintos (com nome), em ordem alfabética, para o
   * filtro de piloto.
   * DRIVER-NAME-03: ids sem nome em NENHUMA notícia (ex.: `gen_*`) são excluídos
   * do filtro quando o ledger também não os nomeia — nunca se inventa nome.
   */
  const pilotos = useMemo(() => {
    const mapa = new Map<string, string>()
    noticias.forEach((n) => {
      if (n.driver_id && n.driver_name && !mapa.has(n.driver_id)) {
        mapa.set(n.driver_id, n.driver_name)
      }
    })
    construirMapaNomesDoLedger(ledgerCarregado, mapa)
    return [...mapa.entries()]
      .filter(([id, nome]) => nome && nome !== id)
      .sort((a, b) => a[1].localeCompare(b[1]))
  }, [noticias, ledgerCarregado])

  const categorias = useMemo(() => {
    const set = new Set<string>()
    noticias.forEach((n) => {
      if (n.category) set.add(n.category)
    })
    return [...set].sort((a, b) => CATEGORIA_ORDEM.indexOf(a) - CATEGORIA_ORDEM.indexOf(b))
  }, [noticias])

  const tipos = useMemo(() => {
    const set = new Set<string>()
    noticias.forEach((n) => {
      if (n.news_type) set.add(n.news_type)
    })
    return [...set]
  }, [noticias])

  /** NEWS-FILTERS-01: etapa escolhida, resolvendo o valor especial `ULTIMA`. */
  const etapaAtiva: number | null = useMemo(() => {
    if (filtroEtapa === 'todas') return null
    if (filtroEtapa === ETAPA_VALOR_ULTIMA) return ultimaEtapa
    const num = Number(filtroEtapa)
    return Number.isFinite(num) && num > 0 ? num : null
  }, [filtroEtapa, ultimaEtapa])

  /**
   * NEWS-FILTERS-01: a rodada `ultima` sem etapa resolvida (ex.: ainda sem
   * notícia de etapa publicada) mostra zero resultados, sem estourar erro.
   */
  const filtradas = useMemo(() => {
    return noticias.filter((n) => {
      if (filtroTemporada !== 'todas' && String(n.season_year) !== filtroTemporada) return false
      if (filtroTipo !== 'todos' && n.news_type !== filtroTipo) return false
      if (filtroCategoria !== 'todas' && n.category !== filtroCategoria) return false
      if (etapaAtiva !== null && n.round_number !== etapaAtiva) return false
      if (filtroPiloto !== 'todos' && n.driver_id !== filtroPiloto) return false
      // NEWS-DETAILS-02: filtro por corrida digitando o NOME do circuito
      // (normalizado, sem acento), combinado com os demais filtros.
      if (filtroCircuito && !normalizarTexto(n.track_name || '').includes(filtroCircuitoN)) {
        return false
      }
      // NEWS-UNREAD-01: "só não vistas".
      if (filtroSoNovas && !ehNova(n)) return false
      return true
    })
  }, [
    noticias,
    filtroTemporada,
    filtroTipo,
    filtroCategoria,
    etapaAtiva,
    filtroPiloto,
    filtroSoNovas,
    ehNova,
    filtroCircuito,
    filtroCircuitoN,
  ])

  /**
   * NEWS-FILTERS-01: contagem por opção de filtro — quantas notícias existem
   * em cada valor, DENTRO do escopo dos outros filtros ativos (AND). Assim o
   * número ao lado da opção mostra o que de fato será exibido ao selecioná-la.
   * Cada faceta é computada isolada, ignorando o próprio filtro (padrão facetado).
   */
  const contagens = useMemo(() => {
    const dentroEscopo = (n: NewsRecord, ignorar: 'etapa' | 'tipo' | 'categoria' | 'piloto') => {
      if (filtroTemporada !== 'todas' && String(n.season_year) !== filtroTemporada) return false
      if (ignorar !== 'etapa' && etapaAtiva !== null && n.round_number !== etapaAtiva) return false
      if (ignorar !== 'tipo' && filtroTipo !== 'todos' && n.news_type !== filtroTipo) return false
      if (ignorar !== 'categoria' && filtroCategoria !== 'todas' && n.category !== filtroCategoria)
        return false
      if (ignorar !== 'piloto' && filtroPiloto !== 'todos' && n.driver_id !== filtroPiloto)
        return false
      if (filtroCircuito && !normalizarTexto(n.track_name || '').includes(filtroCircuitoN)) {
        return false
      }
      return true
    }
    const totalTipo = new Map<string, number>()
    const totalCategoria = new Map<string, number>()
    const totalEtapa = new Map<number, number>()
    const totalPiloto = new Map<string, number>()
    noticias.forEach((n) => {
      if (dentroEscopo(n, 'tipo')) totalTipo.set(n.news_type, (totalTipo.get(n.news_type) || 0) + 1)
      if (dentroEscopo(n, 'categoria'))
        totalCategoria.set(n.category, (totalCategoria.get(n.category) || 0) + 1)
      if (n.round_number && n.round_number > 0 && dentroEscopo(n, 'etapa'))
        totalEtapa.set(n.round_number, (totalEtapa.get(n.round_number) || 0) + 1)
      if (n.driver_id && dentroEscopo(n, 'piloto'))
        totalPiloto.set(n.driver_id, (totalPiloto.get(n.driver_id) || 0) + 1)
    })
    return { tipo: totalTipo, categoria: totalCategoria, etapa: totalEtapa, piloto: totalPiloto }
  }, [noticias, filtroTemporada, filtroTipo, filtroCategoria, etapaAtiva, filtroPiloto])

  // DRIVER-NAME-03: além dos pares ensinados pelo próprio feed, o ledger da
  // carreira (career_state.contracts_ledger) nomeia os ids que nenhuma notícia
  // gravou — sobretudo os novatos gerados `gen_*`. Só EXIBIÇÃO: nada é regravado.
  const mapaNomes = useMemo(() => {
    const mapa = construirMapaNomes(noticias)
    construirMapaNomesDoLedger(ledgerCarregado, mapa)
    return mapa
  }, [noticias, ledgerCarregado])

  // NEWS-DETAILS-02: agrupa por etapa (round) dentro do ano, respeitando a
  // ordenação escolhida ('etapa' = mais recente primeiro; 'ano' = cronológica).
  const gruposExibicao = useMemo(
    () => ordenarEAgrupar(filtradas, filtroOrdem, ehNova),
    [filtradas, filtroOrdem, ehNova],
  )

  if (loading) {
    return (
      <div className="container mx-auto px-4 py-10 text-center text-muted-foreground">
        Carregando o paddock...
      </div>
    )
  }

  if (!career) {
    return (
      <div className="container mx-auto px-4 py-12 text-center">
        <Newspaper className="w-12 h-12 text-muted-foreground mx-auto mb-3 opacity-60" />
        <h2 className="text-xl font-bold mb-2">Nenhuma carreira ativa</h2>
        <p className="text-sm text-muted-foreground">
          Selecione uma carreira para acompanhar as notícias do paddock.
        </p>
      </div>
    )
  }

  return (
    <div className="container mx-auto px-4 py-6 max-w-4xl space-y-5">
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 border-b border-border/60 pb-4">
        <div>
          <Badge
            variant="outline"
            className="text-xs uppercase tracking-wider text-rose-400 border-rose-500/30"
          >
            Paddock
          </Badge>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight mt-1">Notícias</h1>
          <p className="text-xs md:text-sm text-muted-foreground">
            Novatos, aposentadorias, transferências e resultados das suas temporadas.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {/* NEWS-UNREAD-01: contador e ação explícita de marcar como visto. */}
          {totalNaoVistas > 0 && (
            <Badge className="gap-1 bg-primary text-primary-foreground font-bold">
              <Sparkles className="w-3 h-3" />
              {totalNaoVistas} nova{totalNaoVistas === 1 ? '' : 's'}
            </Badge>
          )}
          <Button onClick={buscarNoticias} disabled={buscando} variant="outline" className="gap-2">
            <RefreshCw className={`w-4 h-4 ${buscando ? 'animate-spin' : ''}`} />
            {buscando ? 'Buscando...' : 'Buscar notícias'}
          </Button>
          {totalNaoVistas > 0 && (
            <Button
              onClick={marcarTudoComoVisto}
              disabled={marcando}
              variant="outline"
              className="gap-2 border-primary/40 text-primary hover:bg-primary/10"
              title="Marca todas as notícias como vistas (some o destaque de nova)"
            >
              <CheckCheck className="w-4 h-4" />
              {marcando ? 'Marcando...' : 'Marcar vistas'}
            </Button>
          )}
        </div>
      </div>

      {erro && (
        <div className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 flex items-center gap-2 text-xs text-amber-200">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{erro}</span>
        </div>
      )}

      {/* NEWS-DETAILS-02: ordenação por etapa (mais recente) ou por ano — mantida
          fora do cartão de filtros para sempre estar visível. */}
      <div className="flex items-center gap-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          Ordenar
        </span>
        <Select value={filtroOrdem} onValueChange={setFiltroOrdem}>
          <SelectTrigger className="w-[140px] h-8 text-xs" aria-label="Ordenação">
            <SelectValue placeholder="Ordenar" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="novas">Não vistas primeiro</SelectItem>
            <SelectItem value="etapa">Por etapa</SelectItem>
            <SelectItem value="ano">Por ano</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* NEWS-FILTERS-01: filtros combináveis (AND) — cada opção mostra quantas
          notícias ela traz dentro do escopo dos outros filtros ativos. */}
      <Card className="bg-card/40 border-border/60">
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <Filter className="w-3.5 h-3.5" />
              Filtros
            </span>
            <Select value={filtroTemporada} onValueChange={setFiltroTemporada}>
              <SelectTrigger className="w-[150px] h-8 text-xs">
                <SelectValue placeholder="Temporada" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas as temporadas</SelectItem>
                {temporadas.map((t) => (
                  <SelectItem key={t} value={String(t)}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={filtroEtapa} onValueChange={setFiltroEtapa}>
              <SelectTrigger className="w-[170px] h-8 text-xs">
                <SelectValue placeholder="Etapa" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas as etapas</SelectItem>
                <SelectItem value={ETAPA_VALOR_ULTIMA}>
                  Última etapa{ultimaEtapa ? ` (R${ultimaEtapa})` : ''}
                </SelectItem>
                {etapas.map((r) => (
                  <SelectItem key={r} value={String(r)}>
                    Rodada {r} · {contagens.etapa.get(r) || 0} notícia
                    {(contagens.etapa.get(r) || 0) === 1 ? '' : 's'}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={filtroPiloto} onValueChange={setFiltroPiloto}>
              <SelectTrigger className="w-[190px] h-8 text-xs">
                <SelectValue placeholder="Piloto" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os pilotos</SelectItem>
                {pilotos.map(([pid, pnome]) => (
                  <SelectItem key={pid} value={pid}>
                    {pnome} · {contagens.piloto.get(pid) || 0}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={filtroCategoria} onValueChange={setFiltroCategoria}>
              <SelectTrigger className="w-[150px] h-8 text-xs">
                <SelectValue placeholder="Categoria" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas as categorias</SelectItem>
                {categorias.map((c) => (
                  <SelectItem key={c} value={c}>
                    {CATEGORIA_META[c] || c} · {contagens.categoria.get(c) || 0}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={filtroOrdem} onValueChange={setFiltroOrdem}>
              <SelectTrigger className="w-[140px] h-8 text-xs" aria-label="Ordenação">
                <SelectValue placeholder="Ordenar" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="etapa">Mais recente</SelectItem>
                <SelectItem value="ano">Por ano</SelectItem>
              </SelectContent>
            </Select>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={filtroCircuito}
                onChange={(e) => setFiltroCircuito(e.target.value)}
                placeholder="Buscar circuito (ex.: Silverstone)"
                className="w-[230px] h-8 text-xs pl-8"
              />
            </div>
            {filtrosAtivos > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={limparFiltros}
                className="h-8 gap-1.5 text-xs"
              >
                <X className="w-3.5 h-3.5" />
                Limpar filtros
              </Button>
            )}
            <span className="text-xs text-muted-foreground ml-auto">
              {filtradas.length} notícia{filtradas.length === 1 ? '' : 's'}
            </span>
          </div>
          {filtrosAtivos > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/40">
              {filtroTemporada !== 'todas' && (
                <Badge variant="outline" className="text-[10px] font-mono gap-1">
                  Temporada {filtroTemporada}
                  <button
                    onClick={() => setFiltroTemporada('todas')}
                    className="hover:text-foreground"
                    aria-label="Remover filtro de temporada"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </Badge>
              )}
              {filtroEtapa !== 'todas' && (
                <Badge variant="outline" className="text-[10px] font-mono gap-1">
                  {etapaAtiva ? `Rodada ${etapaAtiva}` : 'Última etapa (sem etapa publicada)'}
                  <button
                    onClick={() => setFiltroEtapa('todas')}
                    className="hover:text-foreground"
                    aria-label="Remover filtro de etapa"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </Badge>
              )}
              {filtroPiloto !== 'todos' && (
                <Badge variant="outline" className="text-[10px] font-mono gap-1">
                  {pilotos.find(([pid]) => pid === filtroPiloto)?.[1] || filtroPiloto}
                  <button
                    onClick={() => setFiltroPiloto('todos')}
                    className="hover:text-foreground"
                    aria-label="Remover filtro de piloto"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </Badge>
              )}
              {filtroCategoria !== 'todas' && (
                <Badge variant="outline" className="text-[10px] font-mono gap-1">
                  {CATEGORIA_META[filtroCategoria] || filtroCategoria}
                  <button
                    onClick={() => setFiltroCategoria('todas')}
                    className="hover:text-foreground"
                    aria-label="Remover filtro de categoria"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </Badge>
              )}
              {filtroTipo !== 'todos' && (
                <Badge variant="outline" className="text-[10px] font-mono gap-1">
                  {TIPO_LABEL[filtroTipo] || filtroTipo}
                  <button
                    onClick={() => setFiltroTipo('todos')}
                    className="hover:text-foreground"
                    aria-label="Remover filtro de tipo"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </Badge>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {filtradas.length === 0 ? (
        <Card className="border-dashed bg-card/40">
          <CardContent className="py-12 text-center space-y-3">
            <Newspaper className="w-12 h-12 text-muted-foreground mx-auto opacity-60" />
            {noticias.length === 0 ? (
              <>
                <h3 className="text-lg font-bold">Nenhuma notícia ainda</h3>
                <p className="text-sm text-muted-foreground max-w-md mx-auto">
                  Clique em <strong>Buscar notícias</strong> para o paddock publicar o que já
                  aconteceu na sua carreira: safras de novatos, aposentadorias, transferências e os
                  resultados das etapas homologadas.
                </p>
              </>
            ) : (
              <>
                <h3 className="text-lg font-bold">Nenhuma notícia com esses filtros</h3>
                <p className="text-sm text-muted-foreground max-w-md mx-auto">
                  A combinação de filtros aplicada não trouxe nenhuma notícia. Ajuste ou limpe os
                  filtros para ver o restante do feed.
                </p>
              </>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-8">
          {gruposExibicao.map((grupo) => (
            <section key={grupo.chave} className="space-y-3">
              <div className="flex items-center gap-3 border-b border-border/40 pb-1.5">
                <h2 className="text-sm font-bold tracking-wide">
                  {grupo.chave === 'novas|0' ? (
                    <span className="flex items-center gap-1.5 text-primary">
                      <Sparkles className="w-3.5 h-3.5" /> Não vistas
                    </span>
                  ) : grupo.chave === 'anteriores|0' ? (
                    'Já vistas'
                  ) : grupo.rodada ? (
                    `Etapa ${grupo.rodada}`
                  ) : (
                    'Fora de etapa'
                  )}
                  {grupo.pista ? ` · ${grupo.pista}` : ''}
                </h2>
                <Badge variant="outline" className="text-[10px] font-mono">
                  {grupo.ano}
                </Badge>
                <span className="text-[11px] text-muted-foreground">
                  {grupo.itens.length} notícia{grupo.itens.length === 1 ? '' : 's'}
                </span>
              </div>
              {grupo.itens.map((nOriginal) => {
                // NEWS-DETAILS-02: marcador "Sprint" no título sem mutar o registro
                const n =
                  nOriginal.news_type === 'SPRINT' && !nOriginal.headline.startsWith('Sprint')
                    ? { ...nOriginal, headline: `Sprint: ${nOriginal.headline}` }
                    : nOriginal
                const meta = TIPO_META[n.news_type] || TIPO_META.GENERAL
                const nova = ehNova(nOriginal)
                return (
                  <Card
                    key={n.id}
                    className={`bg-card/70 ${
                      nova ? 'border-primary/50 border-l-2 border-l-primary' : 'border-border/80'
                    }`}
                  >
                    <CardHeader className="p-4 pb-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          {nova && (
                            <span
                              className="w-2 h-2 rounded-full bg-primary shrink-0"
                              title="Não vista"
                            />
                          )}
                          <Badge
                            variant="outline"
                            className={`text-[10px] font-bold gap-1 ${meta.classe}`}
                          >
                            {meta.icon}
                            {meta.label}
                          </Badge>
                          {n.category && n.category !== 'GERAL' && (
                            <Badge variant="outline" className="text-[10px] font-mono">
                              {n.category}
                            </Badge>
                          )}
                        </div>
                        <span className="text-[11px] text-muted-foreground font-mono">
                          {formatarData(n.published_at)}
                        </span>
                      </div>
                      <CardTitle className="text-base font-extrabold mt-1.5 leading-snug">
                        {substituirIdsPorNomes(n.headline, mapaNomes)}
                      </CardTitle>
                    </CardHeader>
                    {(n.body || n.track_name) && (
                      <CardContent className="p-4 pt-0 space-y-1">
                        {n.body && (
                          <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-line">
                            {substituirIdsPorNomes(n.body, mapaNomes)}
                          </p>
                        )}
                        {n.track_name && (
                          <p className="text-[11px] text-muted-foreground font-mono">
                            {n.track_name}
                          </p>
                        )}
                      </CardContent>
                    )}
                  </Card>
                )
              })}
            </section>
          ))}
        </div>
      )}

      <p className="text-[11px] text-muted-foreground text-center pt-2">
        As notícias nascem de fatos gravados na sua carreira. Nada aqui é gerado por texto
        aleatório.{' '}
        <Link to="/temporada" className="underline hover:text-foreground">
          Ver a temporada
        </Link>
      </p>
    </div>
  )
}
