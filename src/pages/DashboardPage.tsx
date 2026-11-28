import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Briefcase, ChevronRight, Layers, Plane, Play, Plus, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import { careerService, type CareerRecord } from '@/services/career'
import {
  resolveUserEffectiveBenefit,
  type CommercialPlanCode,
} from '@/services/commercialPlanService'
import { getMaxCareersAllowed } from '@/config/careerLimits'
import { activeCircuits, circuits, drivers, engines, structures, teams } from '@/data/game'
import { buildAssetUrl } from '@/services/assetsResolver'
import { APP_VERSION } from '@/config/version'

/**
 * APEX-REDESIGN-01.07 — Dashboard do Usuário (/painel).
 *
 * Substitui o Dashboard genérico de GamePages.tsx (que permanece exportado e
 * intacto para quem o importar). Layout conforme a prancha aprovada
 * "painel_apex_gp_manager_2.0.png" — referência de LAYOUT apenas: números e
 * imagens vêm dos catálogos oficiais e dos serviços reais, nunca da prancha.
 *
 * R02 — refinamento visual (Ajustes 01 e 04 a 08):
 * - Ajuste 01: fundo escuro uniforme do DS (#0E171D) apenas nesta página —
 *   a fotografia global (.app-background, Layout) é recolorida via CSS :has()
 *   no ancestral comum; nenhuma outra página é afetada.
 * - Ajuste 04: seção ATALHOS removida (o botão "Minhas carreiras" já existe
 *   nas ações de boas-vindas); nenhuma rota foi excluída.
 * - Ajuste 06: traçados de circuito em branco via filter CSS no <img>
 *   (brightness(0) invert(1)), recoloração SÓ na camada de apresentação —
 *   os SVGs canônicos e os usados na corrida ao vivo não são alterados.
 * - Ajuste 07: rodapé único — o rodapé global fica oculto nesta página
 *   (via CSS :has()); o rodapé local carrega marca, versão, ano e aviso.
 * - Ajuste 08: "Modo viagem" e "Sincronização local" não possuem fonte de
 *   dados real — exibem "Status indisponível" em tipografia neutra, sem
 *   simular sucesso.
 * - O catálogo de circuitos não possui contagem de "curvas" — os cards de
 *   destaque exibem extensão e número de voltas do catálogo oficial.
 */

/** Helper local ISO-3166 → emoji de bandeira (não existe helper no projeto). */
function bandeiraIso(codigo: string | undefined): string {
  if (!codigo || codigo.length !== 2) return '🏳️'
  const base = 0x1f1e6
  const [a, b] = codigo.toUpperCase()
  return String.fromCodePoint(base + a.charCodeAt(0) - 65, base + b.charCodeAt(0) - 65)
}

const UNLIMITED_SLOTS = 999999

type ModuloMedia = 'circuit' | 'cover' | 'portrait' | 'engine'

interface ModuloCard {
  titulo: string
  contagem: number
  descricao: string
  href: string
  media: ModuloMedia
  imagem: string
  alt: string
}

const monza = circuits.find((c) => c.trackIndex === 16)
const silverstone = circuits.find((c) => c.trackIndex === 12)
const spa = circuits.find((c) => c.trackIndex === 13)

/** O Mundo APEX — contagens DINÂMICAS dos catálogos oficiais. */
const MODULOS: ModuloCard[] = [
  {
    titulo: 'Circuitos',
    contagem: circuits.length,
    descricao: `${activeCircuits.length} ativos · ${circuits.length - activeCircuits.length} históricos`,
    href: '/circuitos',
    media: 'circuit',
    imagem: (monza ?? circuits[0]).imagem,
    alt: `Traçado oficial do circuito ${(monza ?? circuits[0]).nome}`,
  },
  {
    titulo: 'Equipes',
    contagem: teams.length,
    descricao: 'Construtores',
    href: '/equipes',
    media: 'cover',
    imagem: teams[2].imagem, // foto institucional oficial (equipe_0003.jpg)
    alt: 'Foto institucional oficial de equipe',
  },
  {
    titulo: 'Pilotos',
    contagem: drivers.length,
    descricao: 'Perfis e atributos',
    href: '/pilotos',
    media: 'portrait',
    imagem: drivers[0].imagem,
    alt: `Retrato oficial do piloto ${drivers[0].nome}`,
  },
  {
    titulo: 'Motores',
    contagem: engines.length,
    descricao: 'Fornecedores de PU',
    href: '/motores',
    // Decisão do proprietário (herdada da Landing): foto oficial de unidade de
    // potência estruturas/Motor.jpg — NUNCA o emblema do fornecedor.
    imagem: buildAssetUrl('estruturas/Motor.jpg'),
    alt: 'Foto oficial de unidade de potência (motor)',
    media: 'engine',
  },
  {
    titulo: 'Estruturas',
    contagem: structures.length,
    descricao: 'Instalações e QG',
    href: '/estruturas',
    media: 'cover',
    imagem: structures[0].imagem,
    alt: 'Foto oficial de estrutura (instalação da equipe)',
  },
]

const DESTAQUES = [monza, silverstone, spa].filter((c): c is (typeof circuits)[number] =>
  Boolean(c),
)

const formatarKm = (km: number) =>
  km.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })

export default function DashboardPage() {
  const { user } = useAuth()
  const navigate = useNavigate()

  const [careers, setCareers] = useState<CareerRecord[] | null>(null)
  const [plan, setPlan] = useState<CommercialPlanCode | null>(null)
  const [slots, setSlots] = useState<number | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [resuming, setResuming] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  const userId = user?.id
  const userRole = user?.role

  useEffect(() => {
    if (!userId) return
    let ativo = true

    const carregar = async () => {
      setLoadError(false)
      try {
        const lista = await careerService.listUserCareers()
        if (ativo) setCareers(lista)
      } catch {
        // Divergência real do backend, exibida em pt-BR — nunca dado fictício.
        if (ativo) {
          setCareers([])
          setLoadError(true)
        }
      }
      const fallback = getMaxCareersAllowed(userRole)
      try {
        const benefit = await resolveUserEffectiveBenefit(userId)
        if (!ativo) return
        setPlan(benefit.effectivePlan)
        setSlots(benefit.maxCareers)
      } catch {
        if (ativo) {
          setPlan(null)
          setSlots(fallback)
        }
      }
    }

    carregar()
    return () => {
      ativo = false
    }
  }, [userId, userRole, reloadKey])

  const limiteAtingido =
    careers !== null && slots !== null && slots !== UNLIMITED_SLOTS && careers.length >= slots

  const novaCarreira = () => {
    navigate('/carreira/nova')
  }

  const continuarUltima = async () => {
    const ultima = careers?.[0]
    if (!ultima || resuming) return
    setResuming(true)
    try {
      // Mecanismo existente de retomada: define a carreira ativa e abre a Central.
      careerService.setActiveCareer(ultima.id)
      navigate('/equipe')
    } catch {
      toast.error('Não foi possível retomar a carreira. Tente novamente.')
    } finally {
      setResuming(false)
    }
  }

  const slotsLabel = slots === null ? '…' : slots === UNLIMITED_SLOTS ? 'Ilimitado' : String(slots)

  return (
    <div className="dashboard-page">
      <div className="dashboard-shell">
        {/* ================= TOPO: boas-vindas + sua conta ================= */}
        <div className="dash-top">
          <section className="dash-welcome" aria-labelledby="dash-bem-vindo">
            <div className="dash-lights" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((i) => (
                <i key={i} />
              ))}
            </div>
            <p className="dash-eyebrow" translate="no">
              SIMULADOR DE GESTÃO / APEX 2.0
            </p>
            <h1 id="dash-bem-vindo" className="dash-title" translate="no">
              Bem-vindo ao
              <br />
              <span>APEX GP Manager 2.0</span>
            </h1>
            <p className="dash-lead">
              Escolha uma carreira existente, crie uma nova jornada ou explore o universo do jogo.
            </p>

            <div className="dash-actions">
              <button type="button" className="dash-btn dash-btn--primary" onClick={novaCarreira}>
                <Plus size={17} aria-hidden="true" /> Nova carreira
              </button>
              <Link to="/carreiras" className="dash-btn dash-btn--secondary">
                <Briefcase size={17} aria-hidden="true" /> Minhas carreiras
              </Link>
              <span className="dash-actions-sep" aria-hidden="true" />
              <button
                type="button"
                className="dash-btn dash-btn--tertiary"
                onClick={continuarUltima}
                disabled={!careers?.length || resuming}
              >
                {resuming ? 'Retomando…' : 'Continuar última carreira'}
                <Play size={15} aria-hidden="true" />
              </button>
            </div>
            {careers !== null && careers.length === 0 && !loadError && (
              <p className="dash-hint">
                Você ainda não possui carreiras — crie sua primeira jornada para começar.
              </p>
            )}
            {loadError && (
              <p className="dash-hint dash-hint--error">
                Não foi possível carregar suas carreiras agora.{' '}
                <button type="button" onClick={() => setReloadKey((k) => k + 1)}>
                  Tentar novamente
                </button>
              </p>
            )}
          </section>

          <aside className="dash-account" aria-labelledby="dash-conta-titulo">
            <header className="dash-account-head">
              <h2 id="dash-conta-titulo" className="dash-eyebrow" translate="no">
                SUA CONTA APEX
              </h2>
              <span className="dash-plan-badge" translate="no">
                {plan ? `PLANO ${plan}` : 'PLANO —'}
              </span>
            </header>
            <ul className="dash-account-list">
              <li className="dash-account-row">
                <span className="dash-account-label">
                  <Briefcase size={16} aria-hidden="true" /> Carreiras ativas
                </span>
                <span className="dash-account-value dash-account-value--accent">
                  {careers === null ? '…' : careers.length}
                </span>
              </li>
              <li className="dash-account-row">
                <span className="dash-account-label">
                  <Layers size={16} aria-hidden="true" /> Limite de slots
                </span>
                <span
                  className={
                    'dash-account-value ' +
                    (limiteAtingido ? 'dash-account-value--critical' : 'dash-account-value--accent')
                  }
                >
                  {slotsLabel}
                </span>
              </li>
              <li className="dash-account-row">
                <span className="dash-account-label">
                  <Plane size={16} aria-hidden="true" /> Modo viagem
                </span>
                {/* Sem fonte de dados real nesta versão — estado neutro honesto. */}
                <span
                  className="dash-account-value dash-account-value--neutral"
                  title="Indicador sem fonte de dados nesta versão"
                >
                  Status indisponível
                </span>
              </li>
              <li className="dash-account-row">
                <span className="dash-account-label">
                  <RefreshCw size={16} aria-hidden="true" /> Sincronização local
                </span>
                {/* Sem fonte de dados real nesta versão — estado neutro honesto. */}
                <span
                  className="dash-account-value dash-account-value--neutral"
                  title="Indicador sem fonte de dados nesta versão"
                >
                  Status indisponível
                </span>
              </li>
            </ul>
          </aside>
        </div>

        {/* Ajuste 04 (R02): seção ATALHOS removida — o único atalho real
             ("Minhas carreiras") já existe nas ações de boas-vindas acima;
             nenhuma rota foi excluída. "O Mundo APEX" vem imediatamente após
             os painéis de boas-vindas e Sua Conta APEX. */}

        {/* ================= O MUNDO APEX ================= */}
        <section className="dash-section" aria-labelledby="dash-mundo-titulo">
          <div className="dash-section-head">
            <div>
              <h2 id="dash-mundo-titulo" className="dash-eyebrow" translate="no">
                O MUNDO APEX
              </h2>
              <p className="dash-section-title">Explore o universo de gestão.</p>
            </div>
            <p className="dash-section-note">
              Conheça os elementos que formam o ecossistema do APEX.
            </p>
          </div>
          <div className="dash-world-grid">
            {MODULOS.map((m) => (
              <Link key={m.titulo} to={m.href} className="dash-world-card">
                <span className={`dash-media dash-media--${m.media}`}>
                  <img src={m.imagem} alt={m.alt} loading="lazy" width={320} height={180} />
                </span>
                <span className="dash-world-row">
                  <span className="dash-world-title" translate="no">
                    {m.titulo}
                  </span>
                  <span className="dash-world-count">{m.contagem}</span>
                </span>
                <span className="dash-world-desc">{m.descricao}</span>
                <span className="dash-world-cta">
                  Explorar módulo <ChevronRight size={15} aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        </section>

        {/* ================= CIRCUITOS EM DESTAQUE ================= */}
        <section className="dash-section" aria-labelledby="dash-destaque-titulo">
          <div className="dash-section-head">
            <div>
              <h2 id="dash-destaque-titulo" className="dash-eyebrow">
                CIRCUITOS EM DESTAQUE
              </h2>
              <p className="dash-section-title">Descubra pistas icônicas do calendário mundial.</p>
            </div>
            <p className="dash-section-note">
              Três circuitos lendários para você conhecer no APEX.
            </p>
          </div>
          <div className="dash-circuits">
            {DESTAQUES.map((c) => (
              <Link key={c.id} to="/circuitos" className="dash-circuit-card">
                <span className="dash-circuit-media">
                  <img
                    src={c.imagem}
                    alt={`Traçado oficial do ${c.nome}`}
                    loading="lazy"
                    width={140}
                    height={100}
                  />
                </span>
                <span className="dash-circuit-info">
                  <span className="dash-circuit-name">{c.nome}</span>
                  <span className="dash-circuit-country">
                    <span aria-hidden="true">{bandeiraIso(c.codigoPais)}</span> {c.pais}
                  </span>
                  <span className="dash-circuit-stats">
                    {formatarKm(c.extensaoKm)} km · {c.voltas} voltas
                  </span>
                  <span
                    className={
                      c.active
                        ? 'dash-status dash-status--active'
                        : 'dash-status dash-status--historic'
                    }
                  >
                    {c.active ? 'ATIVO' : 'HISTÓRICO'}
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </section>

        <footer className="dash-footer">
          <span className="dash-footer-brand" translate="no">
            APEX GP MANAGER 2.0
          </span>
          <small translate="no">
            © {new Date().getFullYear()} · v{APP_VERSION} · Simulador de gestão de Fórmula 1 · Uso
            não comercial
          </small>
        </footer>
      </div>
    </div>
  )
}
