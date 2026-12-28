import React, { useMemo, useState } from 'react'
import { Handshake, MapPin } from 'lucide-react'
import {
  SponsorProposal,
  evaluateSponsorCounterProposal,
  acceptSponsorProposal,
  getOrInitializeSponsorProposals,
} from '@/services/sponsorNegotiationService'
import { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import { SPONSOR_SLOTS, MAX_SECONDARY_SLOTS, TITLE_SLOT_ID } from '@/config/sponsorSlotsConfig'
import type { SponsorContract } from '@/services/sponsorRevenueService'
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

  // SPONSOR-SLOTS-01: mapa de lugares — quantos estão ocupados e quais estão livres.
  const board = useMemo(() => {
    const ledger = (careerState.contracts_ledger || {}) as ContractsLedger & {
      sponsorContracts?: SponsorContract[]
    }
    const contratos = (ledger.sponsorContracts || []).filter(
      (c) => c.team_id === career.managed_team_id && c.status === 'ACTIVE',
    )
    const tituloOcupado = contratos.some((c) => c.slot === TITLE_SLOT_ID || c.type === 'MAIN')
    return {
      tituloOcupado,
      secundariosOcupados: contratos.filter((c) => c.type === 'SECONDARY'),
      total: MAX_SECONDARY_SLOTS,
      livres: MAX_SECONDARY_SLOTS - contratos.filter((c) => c.type === 'SECONDARY').length,
    }
  }, [careerState, career.managed_team_id])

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

      // SPONSOR-SLOTS-01: depois de assinar, o mercado se recompõe na hora —
      // o lugar que acabou de ser vendido sai da fila e o próximo lugar livre
      // ganha oferta. Antes, a lista ficava vazia e o jogador não tinha como
      // contratar de novo sem trocar de tela.
      // A função é async (persiste as ofertas no banco) — precisa de await.
      const recomposto = await getOrInitializeSponsorProposals({
        careerState: res.updatedState,
        teamId: career.managed_team_id,
        currentYear: res.updatedState.contracts_ledger ? career.current_year || 2026 : 2026,
        currentRound,
      })

      toast.success(res.message)
      onProposalUpdated(recomposto.updatedState)
      closeModal()
    } catch (err: any) {
      toast.error(err.message || 'Erro ao formalizar contrato de patrocínio.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="rounded-2xl border border-border/50 bg-card/40 p-4 sm:p-6 backdrop-blur space-y-6 overflow-hidden">
      {/* SPONSOR-SLOTS-01 — QUANTOS LUGARES EXISTEM E QUANTOS ESTÃO LIVRES */}
      <div className="rounded-xl border border-border/40 bg-black/30 p-3.5 space-y-2">
        <div className="flex items-center gap-2">
          <MapPin className="w-3.5 h-3.5 text-primary" />
          <span className="text-[11px] font-black uppercase tracking-wider text-foreground">
            Lugares de patrocínio
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-black/40 border border-border/30 py-2">
            <span className="block text-[9px] uppercase text-muted-foreground">Título</span>
            <strong
              className={`text-sm font-black ${board.tituloOcupado ? 'text-emerald-400' : 'text-amber-300'}`}
            >
              {board.tituloOcupado ? 'Ocupado' : 'Livre'}
            </strong>
          </div>
          <div className="rounded-lg bg-black/40 border border-border/30 py-2">
            <span className="block text-[9px] uppercase text-muted-foreground">Preenchidos</span>
            <strong className="text-sm font-black text-foreground">
              {board.secundariosOcupados.length}/{board.total}
            </strong>
          </div>
          <div className="rounded-lg bg-black/40 border border-border/30 py-2">
            <span className="block text-[9px] uppercase text-muted-foreground">Livres</span>
            <strong className="text-sm font-black text-primary">{board.livres}</strong>
          </div>
        </div>
        <p className="text-[10px] font-mono text-muted-foreground leading-relaxed pt-1">
          Cada patrocinador ocupa um lugar: asa dianteira, sidepods, asa traseira, bico, cobertura
          do motor, difusor, halo, e oito áreas no macacão de cada piloto. Assinar um lugar não
          fecha os outros.
        </p>
      </div>

      {/* Filtro */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-black/40 border border-border/40 text-xs font-mono">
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

      {activeProposals.length === 0 && (
        <div className="rounded-xl border border-border/40 bg-black/20 p-4 text-center">
          <p className="text-xs font-mono text-muted-foreground">
            {board.livres === 0 && board.tituloOcupado
              ? 'Todos os lugares estão ocupados. Nenhuma oferta pendente.'
              : 'Nenhuma oferta nesta categoria agora. O mercado se recompõe a cada rodada.'}
          </p>
        </div>
      )}

      {/* Tabela — rolagem contida no bloco da tabela, nunca na página */}
      <div className="overflow-x-auto rounded-xl border border-border/30 -mx-1 px-1">
        <table className="w-full text-xs font-mono text-left border-collapse">
          <thead>
            <tr className="border-b border-border/40 text-muted-foreground uppercase text-[10px] tracking-wider bg-black/20">
              <th className="py-2.5 px-3">Lugar</th>
              <th className="py-2.5 px-3">Patrocinador</th>
              <th className="py-2.5 px-3">Tipo</th>
              <th className="py-2.5 px-3 text-right">Fixo Anual</th>
              <th className="py-2.5 px-3 text-center">Duração</th>
              <th className="py-2.5 px-3 text-center">Validade</th>
              <th className="py-2.5 px-3 text-center">Status</th>
              <th className="py-2.5 px-3 text-center">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/20">
            {activeProposals.map((p) => {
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
                  <td className="py-3 px-3 text-[10px] font-bold text-primary">
                    {p.slotLabel || (p.sponsorType === 'MAIN' ? 'Patrocinador principal' : '—')}
                  </td>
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
                  <td className="py-3 px-3 text-right font-bold text-emerald-400">
                    ${(p.fixedValueAnnual / 1_000_000).toFixed(2)}M/ano
                  </td>
                  <td className="py-3 px-3 text-center">
                    {p.durationYears} {p.durationYears === 1 ? 'ano' : 'anos'}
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

            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-black/30 border border-border/30">
              <div>
                <span className="text-muted-foreground block text-[10px]">Lugar:</span>
                <strong className="text-primary">
                  {selectedProposal.slotLabel || 'Patrocinador principal'}
                </strong>
              </div>
              <div>
                <span className="text-muted-foreground block text-[10px]">Tipo de Contrato:</span>
                <strong className="text-foreground">
                  {selectedProposal.sponsorType === 'MAIN' ? 'Principal' : 'Secundário'}
                </strong>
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
