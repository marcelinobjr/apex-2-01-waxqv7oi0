/**
 * PublicCommercialPage — /planos
 * LEVA 1 (APEX 2.01, prancha 12): mesma informação e mesmos links de antes,
 * agora 100% em token do DS — nenhuma família Tailwind crua, nenhum hex, nenhum rgb().
 * Nenhuma regra de negócio foi criada ou alterada: preços, cotas e textos são os mesmos.
 */
import { Link } from 'react-router-dom'
import { Sparkles, ShieldCheck, Check, Zap, ArrowRight, Layers } from 'lucide-react'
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

const FREE_FEATURES = [
  ['1 carreira ativa', 'para novas criações'],
  ['Temporadas ilimitadas', 'e salvamento contínuo em nuvem'],
  ['Universo oficial padrão', 'com todas as 33 equipes e pilotos'],
  ['Gestão completa', 'fábrica, túnel de vento, CFD e finanças'],
  ['Mercado', 'de pilotos, contratos, staff técnico e patrocinadores'],
  ['Academia', 'de jovens pilotos e categorias de base (F2 e F3)'],
  ['Fins de semana completos', 'TL1-3, Quali, Sprint e GP com telemetria'],
]

const PREMIUM_FEATURES = [
  ['Até 5 carreiras ativas', 'simultâneas'],
  ['Universos e grids', 'personalizados'],
  ['Renomeação livre', 'de equipes e pilotos'],
  ['Escolha de equipes', 'participantes e distribuição de pilotos'],
  ['Calendário personalizado', 'e formatos de fim de semana'],
  ['Personalização visual', 'do universo e identidade de equipe'],
  ['Força técnica inicial', 'ajustável dentro dos limites esportivos'],
]

export function PublicCommercialPage() {
  const { user } = useAuth()

  return (
    <div className="min-h-screen bg-background text-foreground pb-16 md:pb-20">
      {/* 1. HERO */}
      <section className="relative overflow-hidden pt-12 md:pt-16 pb-16 md:pb-20 border-b border-border">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-destructive/20 via-background to-background pointer-events-none" />
        <div className="absolute -top-40 -left-40 w-72 h-72 md:w-96 md:h-96 bg-primary/10 rounded-full blur-3xl pointer-events-none" />

        <div className="max-w-6xl mx-auto px-4 md:px-6 relative z-10 text-center space-y-5">
          <Badge variant="brand" className="font-mono uppercase tracking-widest">
            <Zap className="w-3.5 h-3.5" /> APEX GP MANAGER 2.0
          </Badge>

          <h1 className="text-3xl sm:text-5xl lg:text-6xl font-display font-black tracking-tight uppercase">
            Sua equipe. Suas decisões. <span className="text-primary">Seu legado.</span>
          </h1>

          <p className="max-w-2xl mx-auto text-sm sm:text-base text-muted-foreground">
            O mais profundo simulador de gestão de automobilismo. Construa dinastias, desenvolva
            tecnologias de ponta e comande estratégias dinâmicas com telemetria em tempo real.
          </p>

          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-3 pt-2">
            {user ? (
              <Button asChild size="touch" className="font-bold gap-2">
                <Link to="/minha-conta/plano">
                  Ver Meu Plano Atual <ArrowRight className="w-4 h-4" />
                </Link>
              </Button>
            ) : (
              <Button asChild size="touch" className="font-bold gap-2">
                <Link to="/signup">
                  Criar Conta Gratuita <ArrowRight className="w-4 h-4" />
                </Link>
              </Button>
            )}
            <Button asChild variant="outline" size="touch" className="font-semibold">
              <Link to="/carreiras">Acessar Simulador</Link>
            </Button>
          </div>
        </div>
      </section>

      {/* 2. FREE × PREMIUM */}
      <section className="max-w-6xl mx-auto px-4 md:px-6 -mt-8 md:-mt-10 relative z-20">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 md:gap-8">
          {/* FREE */}
          <Card className="bg-card/80 border-border flex flex-col justify-between shadow-2xl">
            <CardHeader className="p-5 md:p-6 pb-4">
              <div className="flex items-center justify-between gap-2 mb-2">
                <Badge variant="outline" className="font-mono text-xs">
                  ACESSO GRATUITO
                </Badge>
                <span className="text-xs font-mono text-dim">Sem cartão</span>
              </div>
              <CardTitle className="text-2xl md:text-3xl font-display font-black text-foreground">
                APEX Free
              </CardTitle>
              <CardDescription className="text-xs leading-relaxed text-muted-foreground">
                Comece sua carreira e construa sua história no automobilismo. O Free NÃO é uma
                demonstração limitada: é a simulação completa.
              </CardDescription>

              <div className="pt-4 flex items-baseline gap-1">
                <span className="text-3xl md:text-4xl font-display font-black text-foreground">
                  R$ 0
                </span>
                <span className="text-xs text-dim font-mono">/ para sempre</span>
              </div>
            </CardHeader>

            <CardContent className="p-5 md:p-6 pt-2 space-y-3 text-xs border-t border-border/60">
              <p className="font-bold text-dim uppercase text-[11px] tracking-wider pt-1">
                Tudo o que você precisa para vencer:
              </p>
              <ul className="space-y-2 text-muted-foreground">
                {FREE_FEATURES.map(([forte, resto]) => (
                  <li key={forte} className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-success shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-foreground">{forte}</strong> {resto}
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>

            <CardFooter className="p-5 md:p-6 pt-4 border-t border-border/60">
              <Button asChild variant="outline" size="touch" className="w-full font-bold">
                <Link to="/carreiras">Jogar Agora no Free</Link>
              </Button>
            </CardFooter>
          </Card>

          {/* PREMIUM */}
          <Card className="bg-gradient-to-b from-card via-card/90 to-background border-primary/50 shadow-2xl flex flex-col justify-between relative overflow-hidden">
            <div className="absolute top-0 right-0 bg-primary text-primary-foreground font-mono text-[10px] font-bold px-3 py-1 rounded-bl-lg uppercase tracking-wider">
              MAIS POPULAR
            </div>

            <CardHeader className="p-5 md:p-6 pb-4">
              <div className="flex items-center justify-between gap-2 mb-2">
                <Badge variant="brand" className="font-mono text-xs">
                  LIBERDADE TOTAL
                </Badge>
              </div>
              <CardTitle className="text-2xl md:text-3xl font-display font-black text-foreground">
                APEX Premium
              </CardTitle>
              <CardDescription className="text-xs leading-relaxed text-muted-foreground">
                Crie seu próprio universo e tenha liberdade para viver diferentes carreiras
                simultâneas.
              </CardDescription>

              <div className="pt-4 space-y-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl md:text-4xl font-display font-black text-foreground">
                    R$ 12,90
                  </span>
                  <span className="text-xs text-dim font-mono">/ mês</span>
                </div>
                <p className="text-[11px] font-mono text-primary font-bold">
                  ou R$ 99,90 no plano anual (economia de ~35%)
                </p>
              </div>
            </CardHeader>

            <CardContent className="p-5 md:p-6 pt-2 space-y-3 text-xs border-t border-border/60">
              <p className="font-bold text-dim uppercase text-[11px] tracking-wider pt-1">
                Todos os recursos Free mais:
              </p>
              <ul className="space-y-2 text-muted-foreground">
                {PREMIUM_FEATURES.map(([forte, resto]) => (
                  <li key={forte} className="flex items-start gap-2">
                    <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-foreground">{forte}</strong> {resto}
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>

            <CardFooter className="p-5 md:p-6 pt-4 border-t border-border/60 flex flex-col gap-2">
              <Button disabled size="touch" className="w-full font-bold cursor-not-allowed">
                Assinar Premium (Em Homologação)
              </Button>
              <span className="text-[10px] text-center text-dim font-mono">
                Checkout de pagamento será ativado na etapa APEX-COMMERCIAL-03.
              </span>
            </CardFooter>
          </Card>
        </div>
      </section>

      {/* 3. OFERTA FUNDADOR */}
      <section className="max-w-6xl mx-auto px-4 md:px-6 pt-10 md:pt-12">
        <div className="rounded-2xl border border-gold/40 bg-gold/10 p-5 sm:p-8 relative overflow-hidden">
          <div className="max-w-2xl space-y-3">
            <Badge variant="gold" className="font-mono uppercase tracking-wider">
              CAMPANHA DE LANÇAMENTO
            </Badge>
            <h3 className="text-xl sm:text-3xl font-display font-black text-foreground">
              Oferta Fundador: R$ 79,90 no primeiro ano
            </h3>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Reconhecimento para a comunidade pioneira do APEX GP Manager 2.0. Os mesmos benefícios
              funcionais do plano Premium anual, com identificação especial de apoiador Fundador
              para futuras campanhas.
            </p>
            <p className="text-[11px] font-mono text-dim">
              * Mesmos limites esportivos do Premium anual (5 carreiras e universos livres). Sem
              vantagens de simulação no motor.
            </p>
          </div>
        </div>
      </section>

      {/* 4. PARIDADE ESPORTIVA */}
      <section className="max-w-6xl mx-auto px-4 md:px-6 pt-10 md:pt-16">
        <div className="p-5 sm:p-6 rounded-2xl bg-card border border-border text-center space-y-3">
          <ShieldCheck className="w-8 h-8 text-primary mx-auto" />
          <h4 className="text-base sm:text-lg font-display font-bold text-foreground">
            Compromisso com o Fair Play e Paridade Esportiva
          </h4>
          <p className="max-w-2xl mx-auto text-xs text-muted-foreground">
            Nenhuma vantagem de performance, tempo de volta, confiabilidade mecânica ou recurso
            financeiro fictício é vendida no APEX GP Manager. O motor esportivo e a IA competem sob
            as mesmas regras exatas tanto no plano Free quanto no Premium.
          </p>
          <div className="pt-1 flex items-center justify-center gap-2 text-[11px] text-dim font-mono">
            <Layers className="w-3.5 h-3.5" /> Free e Premium: mesmo motor, mesmas regras
          </div>
        </div>
      </section>
    </div>
  )
}
