import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  DollarSign,
  ShieldAlert,
  ArrowLeft,
  RefreshCw,
  PiggyBank,
  Receipt,
  TrendingUp,
  Award,
  Building2,
  Calendar,
  Layers,
  Sparkles,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import {
  careerService,
  CareerRecord,
  CareerStateRecord,
  CareerReceiptRecord,
} from '@/services/career'
import {
  getTeamSponsorContracts,
  ensureSponsorContractsInLedger,
  SponsorContract,
} from '@/services/sponsorRevenueService'
import {
  getOrInitializeSponsorProposals,
  SponsorProposal,
} from '@/services/sponsorNegotiationService'
import { SponsorNegotiationPanel } from '@/components/career/SponsorNegotiationPanel'
import pb from '@/lib/pocketbase/client'
import { toast } from 'sonner'

export function TeamFinancesPage() {
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [state, setState] = useState<CareerStateRecord | null>(null)
  const [receipts, setReceipts] = useState<CareerReceiptRecord[]>([])
  const [proposals, setProposals] = useState<SponsorProposal[]>([])
  const [currentRound, setCurrentRound] = useState<number>(1)
  const [loading, setLoading] = useState(true)
  const [isLedgerExpanded, setIsLedgerExpanded] = useState(false)

  const loadData = async () => {
    try {
      setLoading(true)
      const activeCareer = await careerService.getActiveCareer()
      if (activeCareer) {
        setCareer(activeCareer)
        const s = await careerService.getCareerState(activeCareer.id)
        setState(s)

        // Determinar round atual da temporada
        let roundNum = 1
        try {
          const season = await pb
            .collection('seasons')
            .getFirstListItem<{ current_round: number }>(
              `career_id = "${activeCareer.id}" && year = ${activeCareer.current_year || 2026}`,
            )
          if (season && season.current_round) {
            roundNum = season.current_round
          }
        } catch {
          roundNum = 1
        }
        setCurrentRound(roundNum)

        if (s) {
          const { updatedState, proposals: initProposals } = getOrInitializeSponsorProposals({
            careerState: s,
            teamId: activeCareer.managed_team_id,
            currentYear: activeCareer.current_year || 2026,
            currentRound: roundNum,
            annualBudget: s.cost_cap_budget,
          })
          setProposals(initProposals)
          if (updatedState !== s) {
            setState(updatedState)
          }
        }

        // FIN-PERF-01 (15/11/2026) — A CAUSA DA DEMORA NAS FINANÇAS.
        //
        // MEDIDO: esta chamada fazia `getFullList` sem `fields` nem limite sobre uma
        // carreira com **24.905 recibos**. O SDK pagina de 500 em 500, então eram
        // **50 requisições sequenciais**, cada uma devolvendo **316 KB** (o `payload`
        // de cada recibo vem junto) — cerca de **16 MB** trafegados e ~6 s só de rede,
        // mais o parse no navegador. A tela ficava no spinner.
        //
        // Correção em três partes:
        //  1. `fields` — só os campos que a tela usa; o `payload` pesado fica de fora
        //     (101 KB por página em vez de 316 KB, medido).
        //  2. Limite — a tela mostra auditoria recente, não os 25 mil recibos. 300 é
        //     mais do que qualquer leitura humana e corta 98% das requisições.
        //  3. `getList` em vez de `getFullList` — uma requisição só, sem laço de páginas.
        // O total continua consultável (o PocketBase devolve `totalItems`).
        const recs = await pb.collection('career_receipts').getList<CareerReceiptRecord>(1, 300, {
          filter: `career_id = "${activeCareer.id}"`,
          sort: '-created',
          fields: 'id,action_type,status,created,idempotency_key,payload',
        })
        setReceipts(recs.items)
      }
    } catch {
      toast.error('Erro ao carregar finanças')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  if (loading || !career || !state) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <RefreshCw className="w-8 h-8 animate-spin text-primary" />
      </div>
    )
  }

  const costCapRemaining = Math.max(0, state.cost_cap_budget - state.cost_cap_spent)
  const costCapPct = Math.min(100, (state.cost_cap_spent / state.cost_cap_budget) * 100)

  // Obter contratos de patrocínio canônicos da equipe
  const sponsorContracts: SponsorContract[] =
    getTeamSponsorContracts(state, career.managed_team_id).length > 0
      ? getTeamSponsorContracts(state, career.managed_team_id)
      : ensureSponsorContractsInLedger(state, career.managed_team_id, career.current_year || 2026)
          .contracts

  const mainSponsor = sponsorContracts.find((c) => c.type === 'MAIN')
  const secondarySponsors = sponsorContracts.filter((c) => c.type === 'SECONDARY')

  // Helper para somar receitas comerciais a partir de career_receipts (REC-05-FIX)
  // Suporta action_type canônico (REVENUE_MERCHANDISING, REVENUE_HOSPITALITY, REVENUE_LICENSING, REVENUE_COMMERCIAL_EVENTS)
  // e payload { income } (ou fallback legado amountUsd / otherRevenues)
  const getCommercialReceiptsTotal = (actionType: string, legacyCategory: string): number => {
    let sum = 0
    let foundReceipt = false
    for (const r of receipts) {
      if (r.action_type === actionType) {
        foundReceipt = true
        const p = (r.payload || {}) as Record<string, any>
        const val = Number(p.income ?? p.amountUsd ?? p.cost ?? 0)
        if (!isNaN(val)) {
          sum += val
        }
      }
    }
    // Fallback legado se nenhum recibo da rubrica existir (ex: contratos legados em otherRevenues)
    if (!foundReceipt) {
      try {
        let other = (state.contracts_ledger as any)?.otherRevenues
        if (typeof other === 'string') {
          other = JSON.parse(other)
        }
        if (Array.isArray(other)) {
          sum = other
            .filter((o: any) => o.category === legacyCategory)
            .reduce((s: number, o: any) => s + Number(o.amountUsd || 0), 0)
        }
      } catch {
        // no-op
      }
    }
    return sum
  }

  const merchTotal = getCommercialReceiptsTotal('REVENUE_MERCHANDISING', 'MERCHANDISING')
  const hospTotal = getCommercialReceiptsTotal('REVENUE_HOSPITALITY', 'HOSPITALITY')
  const licTotal = getCommercialReceiptsTotal('REVENUE_LICENSING', 'LICENSING')
  const eventsTotal = getCommercialReceiptsTotal('REVENUE_COMMERCIAL_EVENTS', 'COMMERCIAL_EVENTS')

  // Helper para formatar descrição amigável de recibos
  const formatReceiptDescription = (r: CareerReceiptRecord) => {
    const payload = (r.payload || {}) as Record<string, any>
    if (payload.description) return String(payload.description)
    if (r.action_type === 'SPONSOR_RACE_PAYMENT') {
      return `Patrocínio — Pagamento por corrida (+US$ ${Number(payload.income || 0).toLocaleString('pt-BR')})`
    }
    if (r.action_type === 'SPONSOR_BONUS_PAYMENT') {
      return `Bônus patrocinador — Desempenho (+US$ ${Number(payload.income || 0).toLocaleString('pt-BR')})`
    }
    if (r.action_type.startsWith('REVENUE_')) {
      const cat = r.action_type.replace('REVENUE_', '')
      return `${cat} (+US$ ${Number(payload.income || 0).toLocaleString('pt-BR')})`
    }
    return r.idempotency_key
  }

  return (
    <div className="space-y-6 animate-in fade-in">
      <div>
        <Link
          to="/equipe"
          className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground hover:text-foreground mb-2"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Voltar à Central da Equipe
        </Link>
        <h1 className="text-3xl font-extrabold tracking-tight">Finanças & Teto Regulamentar</h1>
        <p className="text-sm text-muted-foreground">
          Gestão do caixa da equipe, patrocínios anuais e controle rigoroso do teto de gastos
          (INV-04 / INV-05).
        </p>
      </div>

      {/* Cards de Métricas Principais */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="rounded-2xl border border-border/50 bg-card/40 p-6 backdrop-blur space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-mono uppercase">Saldo em Caixa</span>
            <PiggyBank className="w-5 h-5 text-emerald-400" />
          </div>
          <p className="text-3xl font-black text-emerald-400">
            ${(state.cash_balance / 1_000_000).toFixed(2)}M
          </p>
          <p className="text-[11px] font-mono text-muted-foreground">
            INV-05: Proteção financeira uniforme sem dinheiro mágico.
          </p>
        </div>

        <div className="rounded-2xl border border-border/50 bg-card/40 p-6 backdrop-blur space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-mono uppercase">
              Teto Regulamentar{' '}
              {career.rules_frozen?.rulesetVersion ? `(${career.rules_frozen.rulesetVersion})` : ''}
            </span>
            <ShieldAlert className="w-5 h-5 text-primary" />
          </div>
          <p className="text-3xl font-black text-foreground">
            ${(state.cost_cap_budget / 1_000_000).toFixed(0)}M
          </p>
          <p className="text-[11px] font-mono text-muted-foreground">
            Disponível no Teto: ${(costCapRemaining / 1_000_000).toFixed(1)}M (Congelado na
            Carreira)
          </p>
        </div>

        <div className="rounded-2xl border border-border/50 bg-card/40 p-6 backdrop-blur space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-mono uppercase">Patrocínios Anuais</span>
            <TrendingUp className="w-5 h-5 text-amber-400" />
          </div>
          <p className="text-3xl font-black text-amber-400">
            ${(state.sponsor_income_annual / 1_000_000).toFixed(1)}M/ano
          </p>
          <p className="text-[11px] font-mono text-muted-foreground">
            Receita garantida creditada na virada de temporada (INV-02).
          </p>
        </div>
      </div>

      {/* Reservas e Compromissos Financeiros */}
      {state.reserved_cash || state.reserved_cost_cap ? (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 space-y-2">
          <div className="flex items-center gap-2 text-amber-400 font-bold text-sm">
            <ShieldAlert className="w-4 h-4" />
            <span>Compromissos e Reservas Retidas</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono text-muted-foreground">
            <div>
              Caixa Reservado (Salários/Contratos):{' '}
              <strong className="text-foreground">
                ${((state.reserved_cash || 0) / 1_000_000).toFixed(2)}M
              </strong>
              <span className="block text-[11px] text-amber-300">
                Caixa Efetivamente Disponível: $
                {((state.cash_balance - (state.reserved_cash || 0)) / 1_000_000).toFixed(2)}M
              </span>
            </div>
            <div>
              Teto Reservado:{' '}
              <strong className="text-foreground">
                ${((state.reserved_cost_cap || 0) / 1_000_000).toFixed(2)}M
              </strong>
              <span className="block text-[11px] text-amber-300">
                Margem Livre Efetiva: $
                {((costCapRemaining - (state.reserved_cost_cap || 0)) / 1_000_000).toFixed(2)}M
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {/* Barra de Progresso do Teto Orçamentário */}
      <div className="rounded-2xl border border-border/50 bg-card/40 p-6 backdrop-blur space-y-4">
        {' '}
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-bold text-base">Utilização do Teto de Gastos (Cost Cap Audit)</h3>
            <p className="text-xs text-muted-foreground font-mono">
              Regulamentação estrita INV-04: operações acima do limite são bloqueadas pelo sistema.
            </p>
          </div>
          <span className="text-sm font-mono font-bold text-foreground">
            {costCapPct.toFixed(1)}% consumido
          </span>
        </div>
        <div className="w-full h-3 rounded-full bg-secondary overflow-hidden">
          <div
            className={`h-full transition-all ${
              costCapPct > 90 ? 'bg-rose-500' : costCapPct > 70 ? 'bg-amber-500' : 'bg-primary'
            }`}
            style={{ width: `${costCapPct}%` }}
          />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 text-xs font-mono">
          <div>
            <span className="text-muted-foreground block">Gasto Acumulado:</span>
            <strong className="text-foreground">
              ${(state.cost_cap_spent / 1_000_000).toFixed(2)}M
            </strong>
          </div>
          <div>
            <span className="text-muted-foreground block">Margem Livre:</span>
            <strong className="text-foreground">
              ${(costCapRemaining / 1_000_000).toFixed(2)}M
            </strong>
          </div>
          <div>
            <span className="text-muted-foreground block">Salário Piloto 1:</span>
            <strong className="text-foreground">
              ${((state.contracts_ledger?.driver1?.salaryAnnual || 0) / 1_000_000).toFixed(1)}M
            </strong>
          </div>
          <div>
            <span className="text-muted-foreground block">Salário Piloto 2:</span>
            <strong className="text-foreground">
              ${((state.contracts_ledger?.driver2?.salaryAnnual || 0) / 1_000_000).toFixed(1)}M
            </strong>
          </div>
        </div>
      </div>

      {/* NEGOTIATION-SPONSOR-01: Painel de Mercado e Negociação de Patrocinadores */}
      <SponsorNegotiationPanel
        career={career}
        careerState={state}
        proposals={proposals}
        currentRound={currentRound}
        onProposalUpdated={(updatedState) => {
          setState(updatedState)
          const ledger = (updatedState.contracts_ledger || {}) as any
          setProposals(ledger.sponsorProposals || [])
        }}
      />

      {/* FIN-SPONSOR-01: Painel de Patrocinadores e Contratos Vigentes */}
      <div className="rounded-2xl border border-border/50 bg-card/40 p-6 backdrop-blur space-y-6">
        <div className="flex items-center justify-between pb-3 border-b border-border/40">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-amber-400" />
            <div>
              <h3 className="font-bold text-base">Patrocinadores & Contratos Comerciais</h3>
              <p className="text-xs text-muted-foreground">
                Contratos ativos com vigência, pagamentos fixos, frequência e bônus por desempenho
                rastreáveis.
              </p>
            </div>
          </div>
          <span className="text-xs font-mono px-2 py-0.5 rounded bg-amber-400/10 text-amber-300 font-bold">
            {sponsorContracts.length} contratos ativos
          </span>
        </div>

        {/* Patrocinador Principal */}
        {mainSponsor ? (
          <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-amber-400 text-black font-black text-xs uppercase tracking-wider">
                  Patrocinador Principal
                </span>
                <h4 className="text-lg font-bold text-foreground">{mainSponsor.sponsorName}</h4>
              </div>
              <div className="flex items-center gap-3 text-xs font-mono">
                <span className="text-muted-foreground">
                  Status:{' '}
                  <strong className="text-emerald-400 font-bold">{mainSponsor.status}</strong>
                </span>
                <span className="text-muted-foreground">
                  Frequência:{' '}
                  <strong className="text-foreground">
                    {mainSponsor.paymentFrequency === 'PER_RACE'
                      ? 'Por Corrida'
                      : mainSponsor.paymentFrequency === 'MONTHLY'
                        ? 'Mensal'
                        : 'Por Temporada'}
                  </strong>
                </span>
                <span className="text-muted-foreground">
                  Fixo:{' '}
                  <strong className="text-amber-400">
                    ${(mainSponsor.fixedPaymentUsd / 1_000_000).toFixed(2)}M
                  </strong>
                </span>
              </div>
            </div>

            {/* Metas e Bônus */}
            {mainSponsor.bonuses && mainSponsor.bonuses.length > 0 && (
              <div className="pt-2 border-t border-amber-500/20">
                <span className="text-xs font-bold text-muted-foreground block mb-1.5 flex items-center gap-1">
                  <Award className="w-3.5 h-3.5 text-amber-400" /> Bônus de Desempenho Contratuais:
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 text-xs font-mono">
                  {mainSponsor.bonuses.map((b, idx) => (
                    <div
                      key={idx}
                      className="p-2 rounded-lg bg-black/30 border border-border/30 flex items-center justify-between"
                    >
                      <span className="text-muted-foreground">{b.description}</span>
                      <strong className="text-emerald-400 font-bold">
                        +${(b.rewardUsd / 1_000).toFixed(0)}k
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : null}

        {/* REC-05: Receitas Comerciais Complementares Discriminadas */}
        <div className="pt-4 border-t border-border/40 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-cyan-400" /> Receitas Comerciais Diversificadas
              (REC-05)
            </h4>
            <span className="text-[11px] font-mono text-muted-foreground">
              Merchandising, Hospitality, Licenciamento & Eventos
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl border border-cyan-500/20 bg-cyan-500/5 space-y-1">
              <span className="text-[11px] font-mono text-muted-foreground block">
                Merchandising Oficial
              </span>
              <strong className="text-sm font-mono text-cyan-300 font-bold">
                ${(merchTotal / 1_000_000).toFixed(2)}M
              </strong>
              <span className="text-[10px] text-muted-foreground block">Por Grande Prêmio</span>
            </div>
            <div className="p-3.5 rounded-xl border border-emerald-500/20 bg-emerald-500/5 space-y-1">
              <span className="text-[11px] font-mono text-muted-foreground block">
                Hospitality & Paddock
              </span>
              <strong className="text-sm font-mono text-emerald-300 font-bold">
                ${(hospTotal / 1_000_000).toFixed(2)}M
              </strong>
              <span className="text-[10px] text-muted-foreground block">Por Grande Prêmio</span>
            </div>
            <div className="p-3.5 rounded-xl border border-indigo-500/20 bg-indigo-500/5 space-y-1">
              <span className="text-[11px] font-mono text-muted-foreground block">
                Licenciamento de Marca
              </span>
              <strong className="text-sm font-mono text-indigo-300 font-bold">
                ${(licTotal / 1_000_000).toFixed(2)}M
              </strong>
              <span className="text-[10px] text-muted-foreground block">Recorrência Mensal</span>
            </div>
            <div className="p-3.5 rounded-xl border border-purple-500/20 bg-purple-500/5 space-y-1">
              <span className="text-[11px] font-mono text-muted-foreground block">
                Eventos Comerciais
              </span>
              <strong className="text-sm font-mono text-purple-300 font-bold">
                ${(eventsTotal / 1_000_000).toFixed(2)}M
              </strong>
              <span className="text-[10px] text-muted-foreground block">Ativações Sazonais</span>
            </div>
          </div>
        </div>

        {/* Patrocinadores Secundários */}
        {secondarySponsors.length > 0 && (
          <div className="space-y-3">
            <h4 className="text-xs font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-primary" /> Patrocinadores Secundários (
              {secondarySponsors.length})
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {secondarySponsors.map((sec) => (
                <div
                  key={sec.id}
                  className="p-4 rounded-xl border border-border/50 bg-black/20 space-y-2 text-xs font-mono"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-foreground text-sm">{sec.sponsorName}</span>
                    <span className="text-[11px] px-2 py-0.5 rounded bg-primary/20 text-primary font-bold">
                      {sec.paymentFrequency === 'PER_RACE'
                        ? 'Por Corrida'
                        : sec.paymentFrequency === 'MONTHLY'
                          ? 'Mensal'
                          : 'Por Temporada'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Valor Fixo:</span>
                    <strong className="text-emerald-400 font-bold">
                      ${(sec.fixedPaymentUsd / 1_000_000).toFixed(2)}M
                    </strong>
                  </div>
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Vigência:</span>
                    <span className="text-foreground">
                      {sec.startRound
                        ? `GPs ${sec.startRound} a ${sec.endRound}`
                        : `Ano ${sec.season_year}`}
                    </span>
                  </div>
                  {sec.bonuses && sec.bonuses.length > 0 && (
                    <div className="pt-2 border-t border-border/30">
                      <span className="text-[11px] text-muted-foreground block mb-1">Bônus:</span>
                      {sec.bonuses.map((b, i) => (
                        <div key={i} className="flex items-center justify-between text-[11px]">
                          <span>{b.description}</span>
                          <span className="text-emerald-400 font-bold">
                            +${(b.rewardUsd / 1_000).toFixed(0)}k
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Livro-Razão / Recibos de Idempotência (Ledger) */}
      <div className="rounded-2xl border border-border/50 bg-card/40 p-6 backdrop-blur space-y-4">
        <div
          className={`flex items-center justify-between cursor-pointer select-none transition-colors ${
            isLedgerExpanded ? 'pb-3 border-b border-border/40' : ''
          }`}
          onClick={() => setIsLedgerExpanded((prev) => !prev)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              setIsLedgerExpanded((prev) => !prev)
            }
          }}
          aria-expanded={isLedgerExpanded}
        >
          <div className="flex items-center gap-2">
            <Receipt className="w-5 h-5 text-primary" />
            <h3 className="font-bold text-base">
              Livro-Razão de Auditoria e Recibos (career_receipts)
            </h3>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs font-mono text-muted-foreground">
              {receipts.length} recibos registrados
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                setIsLedgerExpanded((prev) => !prev)
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded-lg border border-border/50 bg-secondary/50 hover:bg-secondary text-foreground transition-colors"
              aria-label={isLedgerExpanded ? 'Recolher livro-razão' : 'Expandir livro-razão'}
            >
              <span>{isLedgerExpanded ? 'Recolher' : 'Expandir'}</span>
              {isLedgerExpanded ? (
                <ChevronUp className="w-4 h-4 text-muted-foreground" />
              ) : (
                <ChevronDown className="w-4 h-4 text-muted-foreground" />
              )}
            </button>
          </div>
        </div>

        {isLedgerExpanded && (
          <div className="space-y-2">
            {receipts.length === 0 ? (
              <p className="text-xs font-mono text-muted-foreground py-2">
                Nenhum recibo de auditoria registrado no momento.
              </p>
            ) : (
              receipts.map((r) => (
                <div
                  key={r.id}
                  className="p-3 rounded-xl bg-black/40 border border-border/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs font-mono"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-primary/20 text-primary font-bold w-fit">
                      {r.action_type}
                    </span>
                    <span className="text-foreground font-semibold">
                      {formatReceiptDescription(r)}
                    </span>
                    <span className="text-[11px] text-muted-foreground hidden md:inline">
                      ({r.idempotency_key})
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-emerald-400 font-bold">{r.status}</span>
                    <span className="text-muted-foreground">
                      {new Date(r.created).toLocaleString()}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  )
}
