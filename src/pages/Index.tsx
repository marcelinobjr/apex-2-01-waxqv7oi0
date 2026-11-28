import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, ChevronDown } from 'lucide-react'
import { assets } from '@/lib/assets'
import { buildAssetUrl } from '@/services/assetsResolver'
import { spriteStyle } from '@/data/brandAssets'
import { circuits, drivers, engines, structures, teams } from '@/data/game'
import { useAuth } from '@/contexts/AuthContext'
import { APP_VERSION } from '@/config/version'

/**
 * APEX-REDESIGN-01.01-R01 — Landing Page adequada às pranchas 01.01 (desktop e mobile).
 *
 * Mesma rota ("/"), mesmos destinos e ações: os cinco cartões de módulo navegam
 * para a área logada (ou /login), CTA principal vai a /login e criação de conta
 * a /signup. O vermelho APEX (--ds-danger) protagoniza títulos de destaque e
 * ações principais; amarelo (--ds-accent) para contagens/kickers. Todas as
 * imagens vêm dos resolvedores canônicos (APEX-ASSET-CANON-01) — as pranchas
 * anexadas são referência de layout, nunca fonte de assets.
 */

const CAPA_FALLBACK =
  'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/logo_base_programa/Capa.jpg'

const modules = [
  {
    title: 'Circuitos',
    value: circuits.length,
    subtitle: '41 ativos · 2 históricos',
    image: circuits[20].imagem, // traçado SVG oficial (Interlagos)
    href: '/circuitos',
    media: 'circuit' as const,
  },
  {
    title: 'Equipes',
    value: teams.length,
    subtitle: 'Construtores',
    image: teams[2].imagem, // foto institucional oficial da equipe (equipe_0003.jpg)
    href: '/equipes',
    media: 'cover' as const,
  },
  {
    title: 'Pilotos',
    value: drivers.length,
    subtitle: 'Perfis e atributos',
    image: drivers[0].imagem,
    href: '/pilotos',
    // APEX-PORTRAIT-01: recorte proporcional ancorado no topo (cover/center top)
    media: 'portrait' as const,
  },
  {
    title: 'Motores',
    value: engines.length,
    subtitle: 'Fornecedores de PU',
    // APEX-REDESIGN-01.01-R06 (Ajuste Motores): render fotográfico oficial de
    // unidade de potência — estruturas/Motor.jpg do repositório canônico,
    // servido pelo resolvedor padrão da pasta estruturas/ (buildAssetUrl),
    // o mesmo mecanismo das demais fotos de estruturas. A contagem de
    // fornecedores segue do catálogo real (engines.length).
    image: buildAssetUrl('estruturas/Motor.jpg'),
    href: '/motores',
    // R07 (Ajuste Motores — pedido do proprietário): a foto aparece INTEIRA
    // (object-fit: contain, centralizada), sem recorte; o restante do box usa
    // o MESMO fundo da página (--ds-bg). APEX-PORTRAIT-01 não se aplica (não
    // é retrato de piloto). Variante própria ("engine") para NÃO tocar no card
    // Estruturas, que hoje também usa o valor "contain" sem classe dedicada.
    media: 'engine' as const,
  },
  {
    title: 'Estruturas',
    value: structures.length,
    subtitle: 'Instalações e QG',
    image: structures[0].imagem,
    href: '/estruturas',
    media: 'contain' as const,
  },
]

export default function Index() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const openModule = (href: string) => navigate(user ? href : '/login')
  return (
    <div className="landing-page">
      {/* Cabeçalho próprio da landing (prancha 01.01): preto, logo à esquerda,
        navegação âncora + ENTRAR (borda) e CRIAR CONTA (vermelho) à direita.
        A navbar global fica oculta nesta página via gate !isLanding no Layout.tsx. */}
      <header className="lnd-header">
        {/* translate="no": protege a marca "APEX" do tradutor automático do navegador */}
        <Link
          to="/"
          className="lnd-header-brand"
          aria-label="APEX GP Manager 2.0 — início"
          translate="no"
        >
          <img
            src={assets.branding.logo}
            onError={(e) => {
              e.currentTarget.src = assets.branding.logoTransparent
            }}
            alt=""
            width={160}
            height={53}
          />
        </Link>
        <nav className="lnd-header-nav" aria-label="Navegação da página">
          {/* translate="no": protege o termo técnico "O Mundo APEX" */}
          <a href="#mundo-apex" translate="no">
            O Mundo APEX
          </a>
        </nav>
        <div className="lnd-header-actions">
          <Link className="lnd-btn lnd-btn-ghost" to="/login">
            Entrar
          </Link>
          <Link className="lnd-btn lnd-btn-primary" to="/signup">
            Criar conta
          </Link>
        </div>
      </header>

      {/* Hero compacto em dois blocos: texto à esquerda, imagem oficial à direita */}
      <section className="lnd-hero">
        <div className="lnd-hero-copy">
          <div className="lnd-lights" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <i key={i} style={{ animationDelay: `${i * 140}ms` }} />
            ))}
          </div>
          <p className="lnd-eyebrow">SIMULADOR DE GESTÃO / APEX 2.0</p>
          {/* translate="no": o Chrome traduzia "Domine o grid." para "Domine a grade" */}
          <h1 translate="no">
            Construa uma equipe.
            <br />
            <span>Domine o grid.</span>
          </h1>
          <p className="lnd-tagline">
            Assuma o comando. Desenvolva seus carros, contrate talentos e tome as decisões que
            definem sua história no automobilismo.
          </p>
          <div className="lnd-hero-actions">
            <div className="lnd-ctas">
              <Link className="lnd-btn lnd-btn-primary" to="/signup">
                Criar conta <ArrowRight size={18} aria-hidden="true" />
              </Link>
              <Link className="lnd-btn lnd-btn-ghost" to="/login">
                Entrar
              </Link>
            </div>
            {/* translate="no": o Chrome traduzia "pistas" para "meninas" */}
            <p className="lnd-hero-stat" translate="no">
              <strong>{circuits.length}</strong>
              <span>
                pistas ao redor
                <br />
                do mundo
              </span>
            </p>
          </div>
        </div>
        <div className="lnd-hero-media">
          <img
            src={assets.branding.cover}
            alt="Imagem oficial do APEX GP Manager 2.0"
            width={1672}
            height={941}
          />
        </div>
        {/* Indicador de continuidade (na base do hero, primeira dobra): clicável,
            rola até "O Mundo APEX" — o offset do cabeçalho fixo é aplicado via
            scroll-margin-top na seção destino. */}
        <a href="#mundo-apex" className="lnd-explore">
          <span className="lnd-explore-label">EXPLORE O MUNDO APEX</span>
          <span className="lnd-explore-arrows" aria-hidden="true">
            <ChevronDown size={18} strokeWidth={3} />
            <ChevronDown size={18} strokeWidth={3} />
          </span>
        </a>
      </section>

      <section className="lnd-section lnd-section-mundo" id="mundo-apex">
        {/* translate="no": protege o título da seção da tradução automática */}
        <div className="lnd-heading" translate="no">
          <div>
            <p className="lnd-eyebrow">BASE DE DADOS OFICIAL</p>
            <h2>O MUNDO APEX</h2>
          </div>
          <p>Explore o universo de gestão.</p>
        </div>
        <div className="lnd-module-grid">
          {modules.map((item) => (
            <button
              onClick={() => openModule(item.href)}
              className="lnd-module-card"
              key={item.title}
              type="button"
              aria-label={`${item.title} — explorar módulo`}
            >
              <span
                className={`lnd-module-media${item.media === 'circuit' ? ' lnd-module-media--circuit' : ''}${item.media === 'portrait' ? ' lnd-module-media--portrait' : ''}${item.media === 'engine' ? ' lnd-module-media--engine' : ''}`}
              >
                <img
                  src={item.image}
                  alt=""
                  loading="lazy"
                  onError={(e) => {
                    e.currentTarget.src = CAPA_FALLBACK
                  }}
                />
              </span>
              <span className="lnd-module-body">
                <span className="lnd-module-head">
                  <span className="lnd-module-title">{item.title}</span>
                  <span className="lnd-module-count">{item.value}</span>
                </span>
                <span className="lnd-module-sub">{item.subtitle}</span>
                <span className="lnd-module-link">
                  Explorar módulo <ArrowRight size={14} aria-hidden="true" />
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Faixa deslizante de emblemas (APEX-REDESIGN-01.01-R05, Ajuste 03):
          TODAS as equipes do catálogo oficial, obtidas dinamicamente (sem slice
          nem lista fixa). O loop contínuo duplica a sequência VISUALMENTE via
          CSS (aria-hidden na cópia) — nunca duplica registros do catálogo nem
          expõe duplicatas a leitores de tela. Pausa no hover e deslocamento
          manual por touch; sem animação automática em prefers-reduced-motion. */}
      <section className="lnd-crests" aria-label="Equipes do grid APEX">
        <p className="lnd-crests-title">EQUIPES LENDÁRIAS · NOVOS DESAFIANTES</p>
        <div className="lnd-crests-track">
          {/* Cópia visual (loop): aria-hidden, fora da árvore de acessibilidade */}
          <div className="lnd-crests-row" aria-hidden="true">
            {teams.map((team, index) => {
              const n = parseInt(String(team.id).replace(/\D/g, ''), 10) || index + 1
              const i = Math.min(Math.max(1, n), 33) - 1
              return (
                <span
                  key={team.id}
                  className="lnd-crest"
                  style={spriteStyle('emblemas', i + 1, 48)}
                />
              )
            })}
          </div>
          {/* Sequência real, exposta a leitores de tela (role="img" + nome) */}
          <div className="lnd-crests-row">
            {teams.map((team, index) => {
              const n = parseInt(String(team.id).replace(/\D/g, ''), 10) || index + 1
              const i = Math.min(Math.max(1, n), 33) - 1
              return (
                <span
                  key={team.id}
                  role="img"
                  aria-label={team.nome}
                  className="lnd-crest"
                  style={spriteStyle('emblemas', i + 1, 48)}
                />
              )
            })}
          </div>
        </div>
      </section>

      <section className="lnd-final">
        {/* translate="no": protege o termo técnico "grid" */}
        <div className="lnd-final-copy" translate="no">
          <p className="lnd-eyebrow">O GRID ESTÁ ESPERANDO</p>
          <h2>Pronto para assumir a equipe?</h2>
        </div>
        <Link className="lnd-btn lnd-btn-primary" to="/signup">
          Criar conta <ArrowRight size={18} aria-hidden="true" />
        </Link>
      </section>

      <footer className="lnd-footer">
        <div className="lnd-footer-top">
          <span className="lnd-footer-brand" translate="no">
            APEX GP MANAGER 2.0
          </span>
          <nav className="lnd-footer-nav" aria-label="Links do rodapé">
            <Link to="/planos">Planos comerciais</Link>
            <Link to="/login">Entrar</Link>
            <Link to="/signup">Criar conta</Link>
          </nav>
        </div>
        <small translate="no">
          APEX GP Manager 2.0 {APP_VERSION} · Simulador de gestão de Fórmula 1 · Uso não comercial
        </small>
      </footer>
    </div>
  )
}
