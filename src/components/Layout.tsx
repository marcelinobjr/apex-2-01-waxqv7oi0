import { useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ChevronDown, Download, Menu, X, Sparkles, Layers } from 'lucide-react'
import { assets } from '@/lib/assets'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import pb from '@/lib/pocketbase/client'
import { careerService } from '@/services/career'
import { toast } from 'sonner'
import { usePwa } from '@/hooks/use-pwa'
import { PwaInstallPrompt } from '@/components/pwa/PwaInstallPrompt'

// UX-UNI-01A-R1.1: ordem aprovada do menu desktop —
// Painel · Minha Equipe · Temporada · Universo APEX · Mais.
// Os demais destinos ficam acessíveis via "Mais"/mobile, e os
// catálogos (Equipes/Pilotos/Motores/Circuitos) recebem a subnav
// do Universo nas próprias páginas (GamePages.tsx).
// APEX_21 / R01 — redistribuição da navegação conforme o mapa R02:
// a Central de Carreira passa a ser o primeiro destino do jogador com carreira
// ativa; Painel e Carreiras continuam acessíveis no menu "Mais".
const baseNavItems = [
  ['/central-carreira', 'Central'],
  ['/equipe', 'Minha Equipe'],
  ['/temporada', 'Temporada'],
  ['/universo-apex', 'Universo APEX'],
  ['/painel', 'Painel do jogador'],
  ['/carreiras', 'Carreiras'],
  ['/challenger', 'Challenger'],
  ['/radar-temporada', 'Radar da Temporada'],
  ['/noticias', 'Notícias'],
  ['/categorias-base', 'Categorias de Base'],
  ['/transfers', 'Transferências'],
  ['/estruturas', 'Estruturas'],
  ['/circuitos', 'Circuitos'],
  ['/equipes', 'Equipes'],
  ['/pilotos', 'Pilotos'],
  ['/motores', 'Motores'],
  // ATALHOS-3D-01 (26/12/2026) — pedido do dono: "faz um atalho para corrida 3d
  // e garagem 3d". As duas páginas existiam e eram alcançáveis apenas digitando
  // a URL (`/corrida-3d` e `/garagem`); ninguém as encontrava no menu.
  ['/garagem-2d', 'Garagem 2D'],
  ['/corrida-2d', 'Corrida 2D'],
  ['/corrida-3d', 'Corrida 3D'],
  ['/garagem', 'Garagem 3D'],
]
const PRIMARY_DESKTOP_ITEMS = 4
const universeNavPaths = ['/universo-apex', '/equipes', '/pilotos', '/motores', '/circuitos']

function isNavigationItemActive(pathname: string, destination: string): boolean {
  const matches = (route: string) => pathname === route || pathname.startsWith(route + '/')
  return destination === '/universo-apex' ? universeNavPaths.some(matches) : matches(destination)
}

const authPaths = [
  '/login',
  '/signup',
  '/verify-email',
  '/forgot-password',
  '/reset-password',
  '/confirm-email-change',
]

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" className="brand" aria-label="APEX GP Manager 2.0">
      <img
        src={compact ? assets.branding.logoReduced : assets.branding.logoTransparent}
        onError={(event) => {
          event.currentTarget.src = assets.branding.logo
        }}
        alt="APEX GP Manager 2.0"
      />
    </Link>
  )
}

export default function Layout() {
  const { user, logout } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [scrolled, setScrolled] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [newEmail, setNewEmail] = useState('')
  // APEX-REDESIGN-01.07-R02 (Ajuste 02): em janelas de desktop estreitas a
  // navbar extrapolava e escondia itens (inclusive o menu do usuário). Os
  // itens que não cabem passam a ser agrupados no menu complementar "Mais" —
  // rotas, permissões, selo de notícias e item ativo preservados.
  const [moreOpen, setMoreOpen] = useState(false)
  const [fitCount, setFitCount] = useState<number | null>(null)
  const desktopNavRef = useRef<HTMLElement | null>(null)
  // Largura unitária já medida por item (cache) — evita re-medir a cada mudança
  // de fitCount (senão o menu entra em loop: some item → muda largura → mede de novo).
  const itemWidthsRef = useRef<Map<string, number>>(new Map())
  const RESERVA_MAIS_PX = 148 // gatilho "Mais" + separador, com folga
  // NEWS-AUTO-01: bolinha vermelha = notícia publicada depois do último "vi".
  const [unreadNews, setUnreadNews] = useState(0)
  const isLanding = location.pathname === '/'
  const isAuth = authPaths.includes(location.pathname)
  const { isInstallable, isIOS, isInstalled, promptInstall } = usePwa()
  const [iosModalOpen, setIosModalOpen] = useState(false)

  // Entrada ADM / Administração visível exclusivamente para SUPERADMIN e Administradores
  const { isAdmin, isSuperAdmin } = useAuth()
  const adminLabel = isSuperAdmin ? 'Administração (Super)' : 'Administração'
  const navItems = isAdmin ? [...baseNavItems, ['/admin', adminLabel]] : baseNavItems

  // Mede o espaço real do menu horizontal e calcula quantos itens cabem.
  // A largura unitária de cada item é medida no DOM com TODOS os itens
  // renderizados (fase "medida"), com o selo de notícias incluído; o gatilho
  // "Mais" é reservado por estimativa fixa, com folga. fitCount null = ainda
  // não medido (renderiza tudo, como antes da primeira medição).
  useEffect(() => {
    const nav = desktopNavRef.current
    if (!nav) return
    const GAP_PX = 18 // gap vigente do menu horizontal (main.css)

    const calcular = () => {
      const itens = Array.from(nav.querySelectorAll<HTMLAnchorElement>('.desktop-nav-item'))
      const cache = itemWidthsRef.current
      // Em mobile o menu desktop está oculto; preserve a primeira medição
      // para quando voltar a ter largura, sem guardar medidas iguais a zero.
      const disponivel = nav.clientWidth
      if (disponivel <= 0) return
      itens.forEach((item, i) => {
        if (i < navItems.length) cache.set(navItems[i][0], item.offsetWidth)
      })
      // Os itens visíveis são sempre o prefixo dos quatro destinos primários.
      let acumulado = 0
      let cabem = 0
      for (const [to] of navItems.slice(0, PRIMARY_DESKTOP_ITEMS)) {
        const largura = cache.get(to) ?? 0
        if (largura <= 0) break // largura ainda desconhecida: não chuta
        if (acumulado + largura + GAP_PX > disponivel - RESERVA_MAIS_PX) break
        acumulado += largura + GAP_PX
        cabem += 1
      }
      // Sempre cabe pelo menos 1 item; o resto vai para "Mais".
      const proximo = Math.max(1, Math.min(cabem, PRIMARY_DESKTOP_ITEMS, navItems.length))
      setFitCount((atual) => (atual === proximo ? atual : proximo))
    }

    calcular()
    const observer = new ResizeObserver(calcular)
    observer.observe(nav)
    window.addEventListener('resize', calcular)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', calcular)
    }
  }, [navItems, user, location.pathname])

  // Mantém a ordem aprovada; destinos primários que não couberem também vão a "Mais".
  const desktopCount = Math.min(fitCount ?? PRIMARY_DESKTOP_ITEMS, PRIMARY_DESKTOP_ITEMS)
  const desktopItems = navItems.slice(0, desktopCount)
  const overflowItems = navItems.slice(desktopCount)
  const isNavActive = (to: string) => isNavigationItemActive(location.pathname, to)
  const navAriaCurrent = (to: string) =>
    isNavActive(to) ? (location.pathname === to ? 'page' : 'location') : undefined
  const maisAtivo =
    !desktopItems.some(([to]) => isNavActive(to)) && overflowItems.some(([to]) => isNavActive(to))

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    onScroll()
    window.addEventListener('scroll', onScroll)
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  useEffect(() => setMenuOpen(false), [location.pathname])

  // Busca a contagem de não lidas ao entrar no app, ao trocar de tela e quando
  // a página de notícias avisa que marcou tudo como visto.
  useEffect(() => {
    let ativo = true
    const consultar = async () => {
      if (!user) return
      try {
        const car = await careerService.getActiveCareer()
        if (!car || !ativo) return
        const res = await pb.send<{ unread: number }>(
          `/backend/v1/paddock/unread?career_id=${encodeURIComponent(car.id)}`,
          { method: 'GET' },
        )
        if (ativo) setUnreadNews(Number(res?.unread) || 0)
      } catch {
        if (ativo) setUnreadNews(0)
      }
    }
    consultar()
    const onSeen = () => setUnreadNews(0)
    window.addEventListener('apex:news-seen', onSeen)
    return () => {
      ativo = false
      window.removeEventListener('apex:news-seen', onSeen)
    }
    // Reconsulta quando muda de tela (barato: uma contagem no servidor).
  }, [user, location.pathname])
  if (isAuth)
    return (
      <main className="min-h-screen">
        <Outlet />
      </main>
    )

  const avatarUrl = user?.avatar
    ? pb.files.getURL(
        {
          id: user.id,
          collectionId: '_pb_users_auth_',
          collectionName: 'users',
          avatar: user.avatar,
        } as never,
        user.avatar,
        { thumb: '100x100' },
      )
    : undefined
  const requestEmailChange = async () => {
    try {
      await pb.collection('users').requestEmailChange(newEmail)
      toast.success('Confirmação enviada ao novo e-mail')
      setNewEmail('')
    } catch {
      toast.error('Não foi possível solicitar a alteração')
    }
  }

  return (
    <div className="app-shell">
      {!isLanding && (
        <div
          className="app-background"
          style={{
            backgroundImage: `linear-gradient(180deg,rgba(10,13,18,.95),rgba(10,13,18,.78),rgba(10,13,18,.96)),url(${assets.branding.background})`,
          }}
        />
      )}
      {/* APEX-REDESIGN-01.01-R02: a landing ("/") tem cabeçalho público próprio
          (lnd-header em Index.tsx) — a navbar do jogo fica oculta lá para não
          duplicar cabeçalho/logotipo. O footer/background já eram ocultos. */}
      {!isLanding && (
        <header
          className="navbar navbar-solid"
          /* UX-UNI-01A-R1.1: Universo APEX marca ativo nos cinco caminhos da
             subnav (/universo-apex, /equipes, /pilotos, /motores, /circuitos)
             sem confundir /equipes com /equipe nem /pilotos com /equipe/pilotos
             (fronteira de segmento de rota). Apenas a seção corrente fica marcada. */
          data-universo-active={
            ['/universo-apex', '/equipes', '/pilotos', '/motores', '/circuitos'].some(
              (p) => location.pathname === p || location.pathname.startsWith(p + '/'),
            )
              ? 'true'
              : undefined
          }
        >
          <div className="nav-inner">
            <Brand />
            <nav className="desktop-nav" aria-label="Navegação principal" ref={desktopNavRef}>
              {desktopItems.map(([to, label]) => (
                <Link
                  key={to}
                  to={to}
                  aria-current={navAriaCurrent(to)}
                  className={'desktop-nav-item' + (isNavActive(to) ? ' active' : '')}
                >
                  {label}
                  {to === '/noticias' && unreadNews > 0 && (
                    <span
                      aria-label={`${unreadNews} notícia(s) nova(s)`}
                      title={`${unreadNews} notícia(s) nova(s)`}
                      className="ml-1.5 inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-destructive text-[10px] font-bold text-destructive-foreground leading-none align-middle"
                    >
                      {unreadNews > 99 ? '99+' : unreadNews}
                    </span>
                  )}
                </Link>
              ))}
              {overflowItems.length > 0 && (
                <DropdownMenu open={moreOpen} onOpenChange={setMoreOpen}>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className={
                        'desktop-nav-more' + (maisAtivo ? ' desktop-nav-more--active' : '')
                      }
                      aria-expanded={moreOpen}
                      aria-haspopup="menu"
                    >
                      Mais
                      <ChevronDown
                        size={14}
                        aria-hidden="true"
                        className={
                          moreOpen ? 'rotate-180 transition-transform' : 'transition-transform'
                        }
                      />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="dark-menu nav-more-menu">
                    {overflowItems.map(([to, label]) => (
                      <DropdownMenuItem key={to} asChild onSelect={() => setMoreOpen(false)}>
                        <Link
                          to={to}
                          aria-current={navAriaCurrent(to)}
                          className={'nav-more-item' + (isNavActive(to) ? ' active' : '')}
                        >
                          {label}
                          {to === '/noticias' && unreadNews > 0 && (
                            <span
                              aria-label={`${unreadNews} notícia(s) nova(s)`}
                              className="ml-2 inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-destructive text-[10px] font-bold text-destructive-foreground leading-none align-middle"
                            >
                              {unreadNews > 99 ? '99+' : unreadNews}
                            </span>
                          )}
                        </Link>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </nav>
            <div className="nav-actions">
              {user ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="user-button">
                      <Avatar>
                        <AvatarImage src={avatarUrl} />
                        <AvatarFallback>{user.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                      </Avatar>
                      <span>{user.name}</span>
                      <ChevronDown size={15} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="dark-menu">
                    {isAdmin && (
                      <DropdownMenuItem onSelect={() => navigate('/admin')}>
                        <Sparkles size={16} className="text-rose-400" />
                        {isSuperAdmin ? 'Painel Superadmin' : 'Painel de Administração'}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onSelect={() => navigate('/minha-conta/plano')}>
                      <Sparkles size={16} className="text-amber-400" />
                      Meu Plano & Acesso
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => navigate('/carreiras')}>
                      <ChevronDown size={16} className="-rotate-90" />
                      Gerenciar Carreiras
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => navigate('/planos')}>
                      <Layers size={16} />
                      Planos Comerciais
                    </DropdownMenuItem>
                    <Dialog>
                      <DialogTrigger asChild>
                        <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                          Alterar e-mail
                        </DropdownMenuItem>
                      </DialogTrigger>
                      <DialogContent className="technical-panel">
                        <DialogHeader>
                          <DialogTitle>Alterar e-mail</DialogTitle>
                          <DialogDescription>
                            Enviaremos uma confirmação para o novo endereço.
                          </DialogDescription>
                        </DialogHeader>
                        <Label htmlFor="change-email">Novo e-mail</Label>
                        <Input
                          id="change-email"
                          type="email"
                          value={newEmail}
                          onChange={(e) => setNewEmail(e.target.value)}
                        />
                        <Button onClick={requestEmailChange}>Enviar confirmação</Button>
                      </DialogContent>
                    </Dialog>
                    <DropdownMenuItem
                      onSelect={() => {
                        logout()
                        navigate('/')
                      }}
                    >
                      Sair
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <Button asChild size="sm">
                  <Link to="/login">Entrar</Link>
                </Button>
              )}
              <button
                className="mobile-menu-button"
                onClick={() => setMenuOpen(true)}
                aria-label="Abrir menu"
              >
                <Menu />
              </button>
            </div>
          </div>
        </header>
      )}
      {menuOpen && (
        <div className="mobile-drawer">
          <button onClick={() => setMenuOpen(false)} aria-label="Fechar menu">
            <X />
          </button>
          <Brand />
          {/* DRAWER-SCROLL-01: os itens vivem numa área rolável própria — em
              telas pequenas o menu transborda e antes ficava CORTADO. O X e a
              marca ficam fixos; a lista rola com a barra APEX sempre visível
              (SCROLLBAR-ALWAYS-01: nativa vermelha no desktop estreito e o
              indicador mobile em src/lib/alwaysVisibleScrollbar.ts). */}
          <nav className="mobile-drawer-scroll" aria-label="Menu">
            {navItems.map(([to, label], index) => (
              <Link
                key={to}
                to={to}
                style={{ animationDelay: `${index * 60}ms` }}
                aria-current={navAriaCurrent(to)}
                className={
                  'flex items-center gap-2' +
                  (isNavActive(to)
                    ? ' active font-semibold underline decoration-primary underline-offset-4'
                    : '')
                }
              >
                {label}
                {to === '/noticias' && unreadNews > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-[10px] font-bold text-white leading-none">
                    {unreadNews > 99 ? '99+' : unreadNews}
                  </span>
                )}
              </Link>
            ))}
            {!isInstalled && (isInstallable || isIOS) && (
              <button
                onClick={() => {
                  setMenuOpen(false)
                  if (isInstallable) promptInstall()
                  else if (isIOS) setIosModalOpen(true)
                }}
                className="mt-4 flex items-center gap-2 px-4 py-2.5 rounded-lg border border-success/40 bg-success/15 text-success font-bold uppercase text-sm tracking-wider text-left"
              >
                <Download className="w-4 h-4 shrink-0" />
                Instalar App no Celular
              </button>
            )}
          </nav>
        </div>
      )}
      <main className={isLanding ? 'landing-main' : 'app-main'}>
        <Outlet />
      </main>
      {!isLanding && (
        <footer className="footer">
          <Brand compact />
          <span>APEX GP Manager 2.0 · {new Date().getFullYear()}</span>
          {!isInstalled && (isInstallable || isIOS) && (
            <button
              onClick={() => {
                if (isInstallable) promptInstall()
                else if (isIOS) setIosModalOpen(true)
              }}
              className="ml-auto text-xs text-emerald-400 hover:text-emerald-300 font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Instalar App
            </button>
          )}
        </footer>
      )}
      {/* Componente discreto de prompt PWA e alerta de atualização */}
      <PwaInstallPrompt />
    </div>
  )
}
