import React from 'react'
import { Link } from 'react-router-dom'
import {
  Sparkles,
  Award,
  ShieldCheck,
  Check,
  X,
  Zap,
  ArrowRight,
  Info,
  Clock,
  Layers,
  ChevronRight,
  HelpCircle,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter,
} from '@/components/ui/card'
import { useAuth } from '@/contexts/AuthContext'

export function PublicCommercialPage() {
  const { user } = useAuth()

  return (
    <div className="min-h-screen bg-black text-white selection:bg-primary selection:text-white pb-20">
      {/* 1. HERO SECTION AUTOMOBILÍSTICA */}
      <section className="relative overflow-hidden pt-16 pb-20 border-b border-border/40">
        {/* Gradiente esportivo de fundo */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-red-950/30 via-black to-black pointer-events-none" />
        <div className="absolute -top-40 -left-40 w-96 h-96 bg-primary/10 rounded-full blur-3xl pointer-events-none" />

        <div className="max-w-6xl mx-auto px-4 relative z-10 text-center space-y-5">
          <Badge className="bg-primary/20 text-primary border-primary/40 font-mono text-xs px-3 py-1 uppercase tracking-widest inline-flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5" /> APEX GP MANAGER 2.0
          </Badge>

          <h1 className="text-4xl sm:text-6xl font-black tracking-tight text-white uppercase font-sans">
            Sua equipe. Suas decisões.{' '}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-red-500 via-rose-400 to-amber-400">
              Seu legado.
            </span>
          </h1>

          <p className="max-w-2xl mx-auto text-sm sm:text-base text-zinc-300 font-mono">
            O mais profundo simulador de gestão de automobilismo. Construa dinastias, desenvolva
            tecnologias de ponta e comande estratégias dinâmicas com telemetria em tempo real.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-4 pt-4">
            {user ? (
              <Button
                asChild
                size="lg"
                className="bg-primary hover:bg-primary/90 text-primary-foreground font-mono font-bold text-xs gap-2"
              >
                <Link to="/minha-conta/plano">
                  Ver Meu Plano Atual <ArrowRight className="w-4 h-4" />
                </Link>
              </Button>
            ) : (
              <Button
                asChild
                size="lg"
                className="bg-primary hover:bg-primary/90 text-primary-foreground font-mono font-bold text-xs gap-2"
              >
                <Link to="/cadastro">
                  Criar Conta Gratuita <ArrowRight className="w-4 h-4" />
                </Link>
              </Button>
            )}
            <Button
              asChild
              variant="outline"
              size="lg"
              className="font-mono text-xs border-border/60"
            >
              <Link to="/carreiras">Acessar Simulador</Link>
            </Button>
          </div>
        </div>
      </section>

      {/* 2. CARDS PRINCIPAIS: FREE VS PREMIUM */}
      <section className="max-w-6xl mx-auto px-4 -mt-10 relative z-20">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {/* CARD 1: APEX FREE */}
          <Card className="bg-card/80 border-border/60 backdrop-blur shadow-2xl flex flex-col justify-between hover:border-zinc-700 transition-all">
            <CardHeader className="pb-4">
              <div className="flex items-center justify-between mb-2">
                <Badge
                  variant="outline"
                  className="border-zinc-700 text-zinc-300 font-mono text-xs"
                >
                  ACESSO GRATUITO
                </Badge>
                <span className="text-xs font-mono text-muted-foreground">Sem cartão</span>
              </div>
              <CardTitle className="text-3xl font-black text-white">APEX Free</CardTitle>
              <CardDescription className="text-xs font-mono text-zinc-300">
                Comece sua carreira e construa sua história no automobilismo. O Free NÃO é uma
                demonstração limitada: é a simulação completa.
              </CardDescription>

              <div className="pt-4 flex items-baseline gap-1">
                <span className="text-4xl font-black font-mono text-white">R$ 0</span>
                <span className="text-xs text-muted-foreground font-mono">/ para sempre</span>
              </div>
            </CardHeader>

            <CardContent className="space-y-3 pt-2 text-xs font-mono border-t border-border/40">
              <p className="font-bold text-white uppercase text-[11px] tracking-wider text-muted-foreground pt-1">
                Tudo o que você precisa para vencer:
              </p>
              <ul className="space-y-2 text-zinc-300">
                <li className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>1 carreira ativa</strong> para novas criações
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>Temporadas ilimitadas e salvamento contínuo em nuvem</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>Universo oficial padrão com todas as 33 equipes e pilotos</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>Gestão completa: fábrica, túnel de vento, CFD e finanças</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>Mercado de pilotos, contratos, staff técnico e patrocinadores</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>Academia de jovens pilotos e categorias de base (F2 e F3)</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>Fins de semana completos: TL1-3, Quali, Sprint e GP com telemetria</span>
                </li>
              </ul>
            </CardContent>

            <CardFooter className="pt-4 border-t border-border/40">
              <Button asChild className="w-full font-mono text-xs font-bold" variant="outline">
                <Link to="/carreiras">Jogar Agora no Free</Link>
              </Button>
            </CardFooter>
          </Card>

          {/* CARD 2: APEX PREMIUM */}
          <Card className="bg-gradient-to-b from-card via-card/90 to-background border-primary/50 shadow-2xl flex flex-col justify-between relative overflow-hidden">
            <div className="absolute top-0 right-0 bg-primary text-primary-foreground font-mono text-[10px] font-bold px-3 py-1 rounded-bl-lg uppercase tracking-wider">
              MAIS POPULAR
            </div>

            <CardHeader className="pb-4">
              <div className="flex items-center justify-between mb-2">
                <Badge className="bg-rose-500/20 text-rose-400 border-rose-500/40 font-mono text-xs">
                  LIBERDADE TOTAL
                </Badge>
              </div>
              <CardTitle className="text-3xl font-black text-white">APEX Premium</CardTitle>
              <CardDescription className="text-xs font-mono text-zinc-300">
                Crie seu próprio universo e tenha liberdade para viver diferentes carreiras
                simultâneas.
              </CardDescription>

              <div className="pt-4 space-y-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-4xl font-black font-mono text-white">R$ 12,90</span>
                  <span className="text-xs text-muted-foreground font-mono">/ mês</span>
                </div>
                <p className="text-[11px] font-mono text-primary font-bold">
                  ou R$ 99,90 no plano anual (economia de ~35%)
                </p>
              </div>
            </CardHeader>

            <CardContent className="space-y-3 pt-2 text-xs font-mono border-t border-border/40">
              <p className="font-bold text-white uppercase text-[11px] tracking-wider text-muted-foreground pt-1">
                Todos os recursos Free mais:
              </p>
              <ul className="space-y-2 text-zinc-300">
                <li className="flex items-start gap-2">
                  <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <span>
                    <strong>Até 5 carreiras ativas</strong> simultâneas
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <span>Criação de universos e grid personalizados</span>
                </li>
                <li className="flex items-start gap-2">
                  <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <span>Renomeação livre de equipes e pilotos</span>
                </li>
                <li className="flex items-start gap-2">
                  <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <span>Escolha de equipes participantes e distribuição de pilotos</span>
                </li>
                <li className="flex items-start gap-2">
                  <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <span>Calendário personalizado e formatos de fim de semana</span>
                </li>
                <li className="flex items-start gap-2">
                  <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <span>Personalização visual do universo e identidade de equipe</span>
                </li>
                <li className="flex items-start gap-2">
                  <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <span>Ajuste da força técnica inicial dentro dos limites esportivos</span>
                </li>
              </ul>
            </CardContent>

            <CardFooter className="pt-4 border-t border-border/40 flex flex-col gap-2">
              <Button
                disabled
                className="w-full font-mono text-xs font-bold bg-primary hover:bg-primary/90 opacity-90 cursor-not-allowed"
              >
                Assinar Premium (Em Homologação)
              </Button>
              <span className="text-[10px] text-center text-muted-foreground font-mono">
                Checkout de pagamento será ativado na etapa APEX-COMMERCIAL-03.
              </span>
            </CardFooter>
          </Card>
        </div>
      </section>

      {/* 3. OFERTA ESPECIAL FUNDADOR */}
      <section className="max-w-6xl mx-auto px-4 pt-12">
        <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-r from-amber-500/10 via-black/60 to-black p-6 sm:p-8 relative overflow-hidden">
          <div className="max-w-2xl space-y-3">
            <Badge className="bg-amber-500/20 text-amber-300 border-amber-500/40 font-mono text-xs uppercase tracking-wider">
              CAMPANHA DE LANÇAMENTO
            </Badge>
            <h3 className="text-2xl sm:text-3xl font-black text-white">
              Oferta Fundador: R$ 79,90 no primeiro ano
            </h3>
            <p className="text-xs sm:text-sm font-mono text-zinc-300">
              Reconhecimento para a comunidade pioneira do APEX GP Manager 2.0. Os mesmos benefícios
              funcionais do plano Premium anual, com identificação especial de apoiador Fundador
              para futuras campanhas.
            </p>
            <p className="text-[11px] font-mono text-muted-foreground">
              * Mesmos limites esportivos do Premium anual (5 carreiras e universos livres). Sem
              vantagens de simulação no motor.
            </p>
          </div>
        </div>
      </section>

      {/* 4. PRINCÍPIO DE FAIR PLAY ESPORTIVO */}
      <section className="max-w-6xl mx-auto px-4 pt-16">
        <div className="p-6 rounded-2xl bg-card/40 border border-border/50 text-center space-y-3">
          <ShieldCheck className="w-8 h-8 text-primary mx-auto" />
          <h4 className="text-lg font-bold text-white">
            Compromisso com o Fair Play e Paridade Esportiva
          </h4>
          <p className="max-w-2xl mx-auto text-xs font-mono text-zinc-400">
            Nenhuma vantagem de performance, tempo de volta, confiabilidade mecânica ou recurso
            financeiro fictício é vendida no APEX GP Manager. O motor esportivo e a IA competem sob
            as mesmas regras exatas tanto no plano Free quanto no Premium.
          </p>
        </div>
      </section>
    </div>
  )
}
