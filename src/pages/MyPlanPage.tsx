import React, { useEffect, useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  Sparkles,
  Award,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Clock,
  Calendar,
  AlertCircle,
  HelpCircle,
  ArrowRight,
  Zap,
  Layers,
  ChevronRight,
  RefreshCw,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useAuth } from '@/contexts/AuthContext'
import {
  resolveUserEffectiveBenefit,
  listCommercialPlans,
  type UserEffectiveBenefit,
  type CommercialPlan,
} from '@/services/commercialPlanService'
import { careerService } from '@/services/career'

export function MyPlanPage() {
  const { user } = useAuth()
  const [benefit, setBenefit] = useState<UserEffectiveBenefit | null>(null)
  const [plans, setPlans] = useState<CommercialPlan[]>([])
  const [careersCount, setCareersCount] = useState<number>(0)
  const [loading, setLoading] = useState(true)

  const loadData = async () => {
    if (!user) return
    try {
      setLoading(true)
      const b = await resolveUserEffectiveBenefit(user.id)
      setBenefit(b)

      const pList = await listCommercialPlans()
      setPlans(pList)

      const userCareers = await careerService.listUserCareers()
      setCareersCount(userCareers.length)
    } catch (err) {
      console.warn('Erro ao carregar dados do plano:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [user])

  const formatShortDate = (isoString?: string) => {
    if (!isoString) return '-'
    const d = new Date(isoString)
    return d.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
  }

  const isPremium = benefit?.effectivePlan === 'PREMIUM'
  const isFounder = benefit?.isFounder
  const isBetaTester = benefit?.isBetaTester
  const courtesy = benefit?.courtesyDetails

  const comparisonFeatures = [
    {
      feature: 'Carreiras simultâneas ativas',
      free: '1 carreira',
      premium: 'Até 5 carreiras',
      highlight: true,
    },
    {
      feature: 'Temporadas ilimitadas e motor de simulação',
      free: 'Sim (Completo)',
      premium: 'Sim (Completo)',
      highlight: false,
    },
    {
      feature: 'Gestão de equipe, P&D, pilotos e finanças',
      free: 'Sim',
      premium: 'Sim',
      highlight: false,
    },
    {
      feature: 'Criação de universos personalizados',
      free: 'Não',
      premium: 'Sim',
      highlight: true,
    },
    {
      feature: 'Renomeação de equipes e pilotos oficiais',
      free: 'Não',
      premium: 'Sim',
      highlight: true,
    },
    {
      feature: 'Escolha de equipes e distribuição inicial',
      free: 'Não',
      premium: 'Sim',
      highlight: true,
    },
    {
      feature: 'Calendários personalizados de GP e Sprint',
      free: 'Não',
      premium: 'Sim',
      highlight: true,
    },
    {
      feature: 'Customização visual do universo',
      free: 'Não',
      premium: 'Sim',
      highlight: true,
    },
    {
      feature: 'Ajuste esportivo de força técnica inicial',
      free: 'Não',
      premium: 'Sim',
      highlight: true,
    },
    {
      feature: 'Cenários alternativos históricos (Futuro)',
      free: 'Não',
      premium: 'Planejado',
      highlight: false,
    },
  ]

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-8 animate-in fade-in">
      {/* 1. CABEÇALHO */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-4 border-b border-border/40">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[11px] font-mono text-primary font-bold uppercase tracking-wider">
              MINHA CONTA · BENEFÍCIOS
            </span>
            <Badge variant="outline" className="text-[10px] font-mono">
              APEX GP MANAGER 2.0
            </Badge>
          </div>
          <h1 className="text-3xl font-black text-white flex items-center gap-2.5">
            Meu Plano & Acesso
          </h1>
          <p className="text-xs text-muted-foreground font-mono">
            Consulte a situação do seu acesso, limites de carreiras e recursos autorizados no
            servidor.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={loadData}
          disabled={loading}
          className="text-xs font-mono gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar Direitos
        </Button>
      </div>

      {/* 2. CARD PRINCIPAL DE STATUS DO PLANO ATUAL */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="md:col-span-2 bg-gradient-to-br from-card/90 via-card/50 to-background border-border/60 shadow-xl backdrop-blur relative overflow-hidden">
          <div className="absolute top-0 right-0 w-64 h-64 bg-primary/5 rounded-full blur-3xl pointer-events-none" />

          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground">
                Plano Vigente Efetivo
              </span>
              {isPremium ? (
                <Badge className="bg-rose-500/20 text-rose-400 border border-rose-500/40 font-mono text-xs flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" /> PREMIUM ATIVO
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="border-zinc-700 text-zinc-300 font-mono text-xs"
                >
                  FREE ATIVO
                </Badge>
              )}
            </div>

            <CardTitle className="text-3xl font-black text-white mt-1">
              {isPremium
                ? isFounder
                  ? 'APEX Premium (Fundador)'
                  : isBetaTester
                    ? 'APEX Premium (Beta Tester)'
                    : 'APEX Premium'
                : 'APEX Free'}
            </CardTitle>

            <CardDescription className="text-xs font-mono text-zinc-300 pt-1">
              {benefit?.playerNotice}
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4 pt-2">
            {/* Bloco de Mensagem de Cortesia se aplicável */}
            {courtesy && (
              <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs font-mono space-y-1">
                <div className="flex items-center gap-2 text-amber-300 font-bold">
                  <Award className="w-4 h-4 text-amber-400" />
                  {isBetaTester
                    ? 'Acesso de Testes Homologado'
                    : isFounder
                      ? 'Reconhecimento Especial Fundador'
                      : 'Benefício Concedido Gratuitamente'}
                </div>
                <p className="text-[11px] text-zinc-300">
                  {courtesy.hasNoExpiration
                    ? 'Acesso Premium ativo por concessão administrativa sem data de vencimento.'
                    : `Você possui acesso completo até ${formatShortDate(courtesy.expiresAt)}. Ao término, suas carreiras criadas serão 100% preservadas e seu acesso retornará ao modo Free.`}
                </p>
              </div>
            )}

            {/* Informações detalhadas */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs font-mono border-t border-border/40">
              <div>
                <span className="text-[10px] text-muted-foreground uppercase block">Situação</span>
                <span className="text-emerald-400 font-bold flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Ativo
                </span>
              </div>
              <div>
                <span className="text-[10px] text-muted-foreground uppercase block">Origem</span>
                <span className="text-white font-bold">
                  {courtesy ? `Cortesia (${courtesy.originReason})` : 'Padrão'}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-muted-foreground uppercase block">
                  Vencimento
                </span>
                <span className="text-white font-bold">
                  {courtesy
                    ? courtesy.hasNoExpiration
                      ? 'Sem vencimento'
                      : formatShortDate(courtesy.expiresAt)
                    : 'Ilimitado (Free)'}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-muted-foreground uppercase block">
                  Cota Carreiras
                </span>
                <span className="text-primary font-bold">
                  {careersCount} / {benefit?.maxCareers || 1} usada(s)
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 3. CARD DE COTAS E RECURSOS */}
        <Card className="bg-card/60 border-border/50 backdrop-blur shadow-xl flex flex-col justify-between">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-bold text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-primary" /> Minha Cota de Carreiras
            </CardTitle>
            <CardDescription className="text-xs font-mono">
              Capacidade máxima autorizada pelo servidor
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4 text-xs font-mono">
            <div className="p-4 rounded-xl bg-black/40 border border-border/40 text-center space-y-1">
              <span className="text-4xl font-black text-white font-mono">
                {careersCount}{' '}
                <span className="text-xl text-muted-foreground font-normal">
                  / {benefit?.maxCareers || 1}
                </span>
              </span>
              <p className="text-[11px] text-muted-foreground">Carreiras ativas no APEX</p>
            </div>

            <div className="space-y-1.5 text-[11px] text-muted-foreground">
              <p className="flex items-center gap-1 text-zinc-300">
                <ShieldCheck className="w-3.5 h-3.5 text-primary" />
                Carreiras legadas são mantidas mesmo após expiração
              </p>
              <p className="flex items-center gap-1 text-zinc-300">
                <ShieldCheck className="w-3.5 h-3.5 text-primary" />
                O motor esportivo é exatamente idêntico nos dois planos
              </p>
            </div>

            <div className="pt-2">
              <Button asChild className="w-full text-xs font-mono font-bold" size="sm">
                <Link to="/carreiras">Gerenciar Minhas Carreiras</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 4. COMPARATIVO COMPLETO FREE X PREMIUM */}
      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-black text-white flex items-center gap-2">
            <Zap className="w-5 h-5 text-primary" /> Comparativo Oficial: Free × Premium
          </h2>
          <p className="text-xs text-muted-foreground font-mono">
            Sem vantagens fictícias de corrida: liberdade criativa e gestão de múltiplos universos.
          </p>
        </div>

        <div className="rounded-xl border border-border/60 bg-card/60 backdrop-blur overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-black/60 border-b border-border/50 text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="py-3 px-4">Recurso / Funcionalidade</th>
                  <th className="py-3 px-4 text-center">APEX Free (R$ 0)</th>
                  <th className="py-3 px-4 text-center text-rose-400">APEX Premium</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/30">
                {comparisonFeatures.map((item, idx) => (
                  <tr
                    key={idx}
                    className={`hover:bg-white/[0.02] transition-colors ${
                      item.highlight ? 'bg-primary/[0.02]' : ''
                    }`}
                  >
                    <td className="py-3 px-4 text-white font-medium flex items-center gap-2">
                      {item.highlight && <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />}
                      {item.feature}
                    </td>
                    <td className="py-3 px-4 text-center text-zinc-300">{item.free}</td>
                    <td className="py-3 px-4 text-center font-bold text-rose-400">
                      {item.premium}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 5. AVISO COMERCIAL DE CONTRATAÇÃO (INTEGRAÇÃO FINANCEIRA FUTURA) */}
      {!isPremium && (
        <div className="p-6 rounded-2xl border border-primary/30 bg-gradient-to-r from-primary/10 via-black/40 to-background flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" /> Deseja assinar o APEX Premium?
            </h3>
            <p className="text-xs font-mono text-zinc-300 max-w-2xl">
              A contratação online via cartão ou Pix com checkout automatizado está em fase final de
              homologação técnica. Em breve você poderá assinar por R$ 12,90/mês ou R$ 99,90/ano.
            </p>
          </div>

          <Button asChild variant="outline" className="text-xs font-mono font-bold shrink-0">
            <Link to="/planos">
              Conhecer Página Comercial <ChevronRight className="w-4 h-4 ml-1" />
            </Link>
          </Button>
        </div>
      )}
    </div>
  )
}
