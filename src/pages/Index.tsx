import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Building2, CarFront, CircuitBoard, Gauge, Users } from 'lucide-react'
import { assets } from '@/lib/assets'
import { spriteStyle } from '@/data/brandAssets'
import { circuits, drivers, engines, structures, teams } from '@/data/game'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { APP_VERSION } from '@/config/version'

/**
 * APEX-REDESIGN-01.01 — Landing Page (prancha 01.01, Grupo 01: Entrada e Carreiras).
 *
 * Reestilização da landing existente: mesma rota ("/"), mesmos destinos e ações —
 * os cinco cartões de módulo navegam para a área logada (ou para /login), o CTA
 * principal vai a /login, o CTA de criação de conta vai a /signup. Nenhuma
 * funcionalidade nova; o visual usa tokens --ds-* (src/design-system/landing.css).
 * Todas as imagens vêm dos resolvedores canônicos (APEX-ASSET-CANON-01).
 */

const modules = [
  {
    title: 'Circuitos',
    count: `${circuits.length} circuitos`,
    image: circuits[20].imagem,
    href: '/circuitos',
    icon: CircuitBoard,
    isCircuit: true,
    imageAlt: 'Traçado de Interlagos',
  },
  {
    title: 'Equipes',
    count: `${teams.length} equipes`,
    image: teams[2].imagem,
    href: '/equipes',
    icon: CarFront,
    isCircuit: false,
    imageAlt: '',
  },
  {
    title: 'Pilotos',
    count: `${drivers.length} pilotos`,
    image: drivers[0].imagem,
    href: '/pilotos',
    icon: Users,
    isCircuit: false,
    imageAlt: '',
  },
  {
    title: 'Motores',
    count: `${engines.length} motores`,
    image: engines[1].imagem,
    href: '/motores',
    icon: Gauge,
    isCircuit: false,
    imageAlt: '',
  },
  {
    title: 'Estruturas',
    count: `${structures.length} estruturas`,
    image: structures[0].imagem,
    href: '/estruturas',
    icon: Building2,
    isCircuit: false,
    imageAlt: '',
  },
]

export default function Index() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const openModule = (href: string) => navigate(user ? href : '/login')
  return (
    <div className="landing-page">
      <section
        className="lnd-hero"
        style={{
          backgroundImage: `linear-gradient(90deg,hsl(var(--background) / .92),hsl(var(--background) / .45),hsl(var(--background) / .8)),url(${assets.branding.cover})`,
        }}
      >
        <div className="lnd-hero-inner">
          <div className="lnd-lights" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <i key={i} style={{ animationDelay: `${i * 140}ms` }} />
            ))}
          </div>
          <p className="lnd-eyebrow">SIMULADOR DE GESTÃO · APEX 2.0</p>
          <img
            className="lnd-logo"
            src={assets.branding.logoTransparent}
            onError={(e) => {
              e.currentTarget.src = assets.branding.logo
            }}
            alt="APEX GP Manager 2.0"
            width={420}
            height={140}
          />
          <h1>
            Construa uma equipe.
            <br />
            <span>Domine o grid.</span>
          </h1>
          <p className="lnd-tagline">
            Assuma o comando, contrate talentos e transforme cada decisão em performance.
          </p>
          <div className="lnd-ctas">
            <Button asChild variant="outline" size="lg">
              <Link to="/login">Entrar</Link>
            </Button>
            <Button asChild size="lg">
              <Link to="/signup">
                Criar conta <ArrowRight size={18} />
              </Link>
            </Button>
          </div>
        </div>
        <div className="lnd-hero-stat">
          <strong>43</strong>
          <span>
            pistas ao redor
            <br />
            do mundo
          </span>
        </div>
        <div className="lnd-scroll-hint" aria-hidden="true">
          ROLE PARA EXPLORAR <span>↓</span>
        </div>
      </section>

      <section className="lnd-section">
        <div className="lnd-heading">
          <div>
            <p className="lnd-eyebrow">BASE DE DADOS OFICIAL</p>
            <h2>O MUNDO APEX</h2>
          </div>
          <p>Todos os elementos para construir sua história no automobilismo.</p>
        </div>
        <div className="lnd-module-grid">
          {modules.map((item, index) => (
            <button
              onClick={() => openModule(item.href)}
              className="lnd-module-card stagger-card"
              style={{ animationDelay: `${index * 60}ms` }}
              key={item.title}
              type="button"
            >
              {item.isCircuit ? (
                <div className="lnd-circuit-media">
                  <img
                    src={item.image}
                    alt={item.imageAlt}
                    onError={(e) => {
                      e.currentTarget.src =
                        'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/logo_base_programa/Capa.jpg'
                    }}
                  />
                </div>
              ) : (
                <img
                  src={item.image}
                  alt=""
                  onError={(e) => {
                    e.currentTarget.src =
                      'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/logo_base_programa/Capa.jpg'
                  }}
                />
              )}
              <div className="lnd-module-overlay" aria-hidden="true" />
              <div className="lnd-module-icon" aria-hidden="true">
                <item.icon />
              </div>
              <div className="lnd-module-info">
                <span className="lnd-eyebrow">{item.count}</span>
                <h3>{item.title}</h3>
                <p>
                  Explorar módulo <ArrowRight size={14} />
                </p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* APEX-PERF-08: faixa de emblemas via sprite de 139 KB (célula recortada por
          background-position), em vez de 20 emblemas JPG soltos. */}
      <section className="lnd-crest-strip">
        <p className="lnd-eyebrow">EQUIPES LENDÁRIAS · NOVOS DESAFIANTES</p>
        <div className="lnd-marquee">
          {[...teams.slice(0, 20), ...teams.slice(0, 20)].map((team, index) => {
            const n = parseInt(String(team.id).replace(/\D/g, ''), 10) || index + 1
            const i = Math.min(Math.max(1, n), 33) - 1
            return (
              <span
                key={`${team.id}-${index}`}
                role="img"
                aria-label={team.nome}
                className="lnd-crest"
                style={spriteStyle('emblemas', i + 1, 64)}
              />
            )
          })}
        </div>
      </section>

      <section className="lnd-final">
        <div className="lnd-final-copy">
          <img
            src={assets.branding.logoReduced}
            onError={(e) => {
              e.currentTarget.src = assets.branding.logo
            }}
            alt=""
            width={88}
            height={29}
          />
          <div>
            <p className="lnd-eyebrow">O GRID ESTÁ ESPERANDO</p>
            <h2>Pronto para assumir a equipe?</h2>
          </div>
        </div>
        <Button asChild size="lg">
          <Link to="/signup">
            Criar conta <ArrowRight size={18} />
          </Link>
        </Button>
      </section>

      <footer className="lnd-footer">
        <img src={assets.branding.logo} alt="APEX GP Manager 2.0" width={130} height={44} />
        <nav className="lnd-footer-nav" aria-label="Links do rodapé">
          <Link to="/planos">Planos comerciais</Link>
          <Link to="/login">Entrar</Link>
          <Link to="/signup">Criar conta</Link>
        </nav>
        <small>
          APEX GP Manager 2.0 {APP_VERSION} · Simulador de gestão de Fórmula 1 · Uso não comercial
        </small>
      </footer>
    </div>
  )
}
