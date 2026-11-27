import React, { useState } from 'react'
import {
  Handshake,
  TrendingUp,
  ShieldAlert,
  Award,
  CheckCircle2,
  XCircle,
  HelpCircle,
  ArrowRight,
  DollarSign,
  Clock,
  Sparkles,
} from 'lucide-react'
import {
  SponsorProposal,
  evaluateSponsorCounterProposal,
  acceptSponsorProposal,
} from '@/services/sponsorNegotiationService'
import { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import { toast } from 'sonner'

interface SponsorNegotiationPanelProps {
  career: CareerRecord
  careerState: CareerStateRecord
  proposals: SponsorProposal[]
  currentRound: number
  onProposalUpdated: (updatedState: CareerStateRecord) => void
}

export function SponsorNegotiationPanel({
  career,
  careerState,
  proposals,
  currentRound,
  onProposalUpdated,
}: SponsorNegotiationPanelProps) {
  const [selectedProposal, setSelectedProposal] = useState<SponsorProposal | null>(null)
  const [filterType, setFilterType] = useState<'ALL' | 'MAIN' | 'SECONDARY'>('ALL')
  const [counterFixedAnnual, setCounterFixedAnnual] = useState<number>(0)
  const [counterDuration, setCounterDuration] = useState<number>(1)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const activeProposals = proposals.filter((p) => {
    if (filterType === 'ALL') return true
    return p.sponsorType === filterType
  })

  const openModal = (p: SponsorProposal) => {
    setSelectedProposal(p)
    setCounterFixedAnnual(p.fixedValueAnnual)
    setCounterDuration(p.durationYears)
  }

  const closeModal = () => {
    setSelectedProposal(null)
  }

  const handleCounter = () => {
    if (!selectedProposal) return

    try {
      setIsSubmitting(true)
      const res = evaluateSponsorCounterProposal({
        proposalId: selectedProposal.id,
        requestedFixedAnnual: counterFixedAnnual,
        requestedDurationYears: counterDuration,
        careerState,
        currentRound,
      })

      // Atualiza proposta no estado local do ledger
      const ledger = (careerState.contracts_ledger || {}) as ContractsLedger
      const existingProposals = (ledger.sponsorProposals || []).map((p) =>
        p.id === res.updatedProposal.id ? res.updatedProposal : p,
      )

      const updatedState: CareerStateRecord = {
        ...careerState,
        contracts_ledger: {
          ...(ledger as any),
          sponsorProposals: existingProposals,
        },
      }

      onProposalUpdated(updatedState)
      setSelectedProposal(res.updatedProposal)

      if (res.response === 'ACCEPTED') {
        toast.success(res.message)
      } else if (res.response === 'COUNTER') {
        toast.info(res.message)
        if (res.counterOffer) {
          setCounterFixedAnnual(res.counterOffer.fixedAnnual)
        }
      } else {
        toast.error(res.message)
      }
    } catch (err: any) {
      toast.error(err.message || 'Erro ao processar contraproposta.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleAccept = async (p: SponsorProposal) => {
    try {
      setIsSubmitting(true)
      const res = await acceptSponsorProposal({
        career,
        careerState,
        proposalId: p.id,
      })

      toast.success(res.message)
      onProposalUpdated(res.updatedState)
      closeModal()
    } catch (err: any) {
      toast.error(err.message || 'Erro ao formalizar contrato de patrocínio.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="rounded-2xl border border-border/50 bg-card/40 p-6 backdrop-blur space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/40">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
            <Handshake className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-lg text-foreground">
                Mercado & Negociação de Patrocinadores
              </h3>
              <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-amber-400/20 text-amber-300">
                NEGOTIATION-SPONSOR-01
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Propostas comerciais calibradas com faixas de mercado, espectro risco x recompensa e
              até 4 rodadas de negociação.
            </p>
          </div>
        </div>

        {/* Filtro */}
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-black/40 border border-border/40 text-xs font-mono">
          <button
            onClick={() => setFilterType('ALL')}
            className={`px-3 py-1.5 rounded-lg transition-colors ${
              filterType === 'ALL'
                ? 'bg-primary text-primary-foreground font-bold'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Todas ({proposals.length})
          </button>
          <button
            onClick={() => setFilterType('MAIN')}
            className={`px-3 py-1.5 rounded-lg transition-colors ${
              filterType === 'MAIN'
                ? 'bg-primary text-primary-foreground font-bold'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Principal ({proposals.filter((p) => p.sponsorType === 'MAIN').length})
          </button>
          <button
            onClick={() => setFilterType('SECONDARY')}
            className={`px-3 py-1.5 rounded-lg transition-colors ${
              filterType === 'SECONDARY'
                ? 'bg-primary text-primary-foreground font-bold'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Secundários ({proposals.filter((p) => p.sponsorType === 'SECONDARY').length})
          </button>
        </div>
      </div>

      {/* Tabela Resumo Comparativo */}
      <div className="overflow-x-auto">
        <table className="w-full text-xs font-mono text-left border-collapse">
          <thead>
            <tr className="border-b border-border/40 text-muted-foreground uppercase text-[10px] tracking-wider bg-black/20">
              <th className="py-2.5 px-3">Patrocinador</th>
              <th className="py-2.5 px-3">Tipo</th>
              <th className="py-2.5 px-3">Perfil de Risco</th>
              <th className="py-2.5 px-3 text-right">Fixo Anual</th>
              <th className="py-2.5 px-3 text-center">Duração</th>
              <th className="py-2.5 px-3">Metas Principais</th>
              <th className="py-2.5 px-3 text-right">Bônus Potencial</th>
              <th className="py-2.5 px-3 text-center">Validade</th>
              <th className="py-2.5 px-3 text-center">Status</th>
              <th className="py-2.5 px-3 text-center">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/20">
            {activeProposals.map((p) => {
              const totalBonusPotential = p.bonuses.reduce((acc, b) => acc + b.rewardUsd, 0)
              const isExpired = currentRound > p.expiryRound || p.status === 'EXPIRED'
              return (
                <tr
                  key={p.id}
                  className={`hover:bg-white/5 transition-colors ${
                    p.status === 'ACCEPTED'
                      ? 'bg-emerald-500/5'
                      : p.status === 'REJECTED' || isExpired
                        ? 'opacity-50'
                        : ''
                  }`}
                >
                  <td className="py-3 px-3 font-bold text-foreground">{p.sponsorName}</td>
                  <td className="py-3 px-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        p.sponsorType === 'MAIN'
                          ? 'bg-amber-400/20 text-amber-300'
                          : 'bg-cyan-500/20 text-cyan-300'
                      }`}
                    >
                      {p.sponsorType === 'MAIN' ? 'Principal' : 'Secundário'}
                    </span>
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className={`text-[10px] font-bold ${
                        p.riskProfile === 'CONSERVATIVE'
                          ? 'text-emerald-400'
                          : p.riskProfile === 'BALANCED'
                            ? 'text-blue-400'
                            : 'text-rose-400'
                      }`}
                    >
                      {p.riskProfile === 'CONSERVATIVE'
                        ? 'Conservador'
                        : p.riskProfile === 'BALANCED'
                          ? 'Equilibrado'
                          : 'Agressivo'}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right font-bold text-emerald-400">
                    ${(p.fixedValueAnnual / 1_000_000).toFixed(2)}M/ano
                  </td>
                  <td className="py-3 px-3 text-center">
                    {p.durationYears} {p.durationYears === 1 ? 'ano' : 'anos'}
                  </td>
                  <td
                    className="py-3 px-3 max-w-[200px] truncate text-muted-foreground"
                    title={p.performanceTargets.join(', ')}
                  >
                    {p.performanceTargets[0] || 'Visibilidade'}
                  </td>
                  <td className="py-3 px-3 text-right font-bold text-amber-300">
                    {totalBonusPotential > 0
                      ? `+US$ ${(totalBonusPotential / 1_000).toFixed(0)}k`
                      : '—'}
                  </td>
                  <td className="py-3 px-3 text-center text-muted-foreground">
                    GP {p.expiryRound}
                  </td>
                  <td className="py-3 px-3 text-center">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        p.status === 'ACCEPTED'
                          ? 'bg-emerald-500/20 text-emerald-400'
                          : p.status === 'REJECTED'
                            ? 'bg-rose-500/20 text-rose-400'
                            : isExpired
                              ? 'bg-muted text-muted-foreground'
                              : 'bg-primary/20 text-primary'
                      }`}
                    >
                      {p.status === 'OPEN' && isExpired ? 'EXPIRED' : p.status}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-center">
                    {p.status === 'OPEN' && !isExpired ? (
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => openModal(p)}
                          className="px-2.5 py-1 rounded-md bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 transition-colors font-bold text-[11px]"
                        >
                          Negociar
                        </button>
                        <button
                          onClick={() => handleAccept(p)}
                          disabled={isSubmitting}
                          className="px-2.5 py-1 rounded-md bg-emerald-600 text-white hover:bg-emerald-500 transition-colors font-bold text-[11px]"
                        >
                          Aceitar
                        </button>
                      </div>
                    ) : (
                      <span className="text-[10px] text-muted-foreground">—</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Banner de Projeção Financeira e Risco x Retorno */}
      <div className="p-4 rounded-xl border border-border/40 bg-black/30 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs font-mono">
        <div className="flex items-center gap-3">
          <TrendingUp className="w-5 h-5 text-emerald-400 shrink-0" />
          <div>
            <span className="font-bold text-foreground">Projeção de Receita Fixa Garantida:</span>
            <p className="text-muted-foreground text-[11px]">
              Valores fixos anuais são garantidos pelas faixas canônicas do seu Tier (
              {careerState.sponsor_income_annual
                ? `$${(careerState.sponsor_income_annual / 1_000_000).toFixed(1)}M/ano atual`
                : 'Calibrado'}
              ). Bônus esportivos não são apresentados como receita líquida garantida.
            </p>
          </div>
        </div>
      </div>

      {/* Modal de Negociação e Contraproposta */}
      {selectedProposal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-in fade-in">
          <div className="bg-card border border-border/60 rounded-2xl p-6 max-w-lg w-full space-y-5 shadow-2xl font-mono text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-border/40">
              <div className="flex items-center gap-2">
                <Handshake className="w-4 h-4 text-amber-400" />
                <h4 className="font-bold text-base text-foreground">
                  Negociação: {selectedProposal.sponsorName}
                </h4>
              </div>
              <button
                onClick={closeModal}
                className="text-muted-foreground hover:text-foreground text-sm font-bold"
              >
                ✕
              </button>
            </div>

            {/* Informações da proposta atual */}
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-black/30 border border-border/30">
              <div>
                <span className="text-muted-foreground block text-[10px]">Tipo de Contrato:</span>
                <strong className="text-foreground">
                  {selectedProposal.sponsorType === 'MAIN' ? 'Principal' : 'Secundário'}
                </strong>
              </div>
              <div>
                <span className="text-muted-foreground block text-[10px]">Perfil de Risco:</span>
                <strong className="text-amber-300">{selectedProposal.riskProfile}</strong>
              </div>
              <div>
                <span className="text-muted-foreground block text-[10px]">Fixo Oferecido:</span>
                <strong className="text-emerald-400">
                  ${(selectedProposal.fixedValueAnnual / 1_000_000).toFixed(2)}M/ano
                </strong>
              </div>
              <div>
                <span className="text-muted-foreground block text-[10px]">Rodada Atual:</span>
                <strong className="text-foreground">
                  {selectedProposal.negotiationRound} de {selectedProposal.maxNegotiationRounds}
                </strong>
              </div>
            </div>

            {/* Histórico da Negociação */}
            {selectedProposal.negotiationHistory.length > 0 && (
              <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                <span className="text-[10px] uppercase font-bold text-muted-foreground block">
                  Histórico de Rodadas:
                </span>
                {selectedProposal.negotiationHistory.map((h, i) => (
                  <div
                    key={i}
                    className="p-2 rounded-lg bg-black/40 border border-border/20 text-[11px]"
                  >
                    <span className="text-muted-foreground font-bold">
                      {h.requestedBy === 'PLAYER' ? 'Sua proposta: ' : 'Resposta do Patrocinador: '}
                    </span>
                    <span>{h.message}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Controles de Contraproposta */}
            <div className="space-y-3 pt-2 border-t border-border/30">
              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-muted-foreground">Valor Fixo Anual Pedido:</span>
                  <strong className="text-emerald-400">
                    ${(counterFixedAnnual / 1_000_000).toFixed(2)}M
                  </strong>
                </div>
                <input
                  type="range"
                  min={selectedProposal.baseValueTier * 0.75}
                  max={selectedProposal.baseValueTier * 1.3}
                  step={200_000}
                  value={counterFixedAnnual}
                  onChange={(e) => setCounterFixedAnnual(Number(e.target.value))}
                  className="w-full accent-amber-400"
                />
                <span className="text-[10px] text-muted-foreground block">
                  Propostas muito acima do teto econômico ({selectedProposal.tierId}) serão
                  recusadas sumariamente.
                </span>
              </div>

              <div>
                <label className="text-muted-foreground block mb-1">
                  Duração Contratual Desejada:
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[1, 2, 3].map((dur) => (
                    <button
                      key={dur}
                      type="button"
                      onClick={() => setCounterDuration(dur)}
                      className={`py-1.5 rounded-lg border text-center transition-colors font-bold ${
                        counterDuration === dur
                          ? 'border-amber-400 bg-amber-400/10 text-amber-300'
                          : 'border-border/40 bg-black/20 text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {dur} {dur === 1 ? 'ano (+5%)' : dur === 2 ? 'anos (base)' : 'anos (-6%)'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Ações */}
            <div className="flex items-center justify-end gap-3 pt-3 border-t border-border/40">
              <button
                type="button"
                onClick={closeModal}
                className="px-4 py-2 rounded-xl border border-border/40 hover:bg-white/5 transition-colors text-muted-foreground"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleCounter}
                disabled={
                  isSubmitting ||
                  selectedProposal.negotiationRound >= selectedProposal.maxNegotiationRounds
                }
                className="px-4 py-2 rounded-xl bg-amber-500 text-black hover:bg-amber-400 transition-colors font-bold"
              >
                Enviar Contraproposta
              </button>
              <button
                type="button"
                onClick={() => handleAccept(selectedProposal)}
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white hover:bg-emerald-500 transition-colors font-bold"
              >
                Aceitar & Assinar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
