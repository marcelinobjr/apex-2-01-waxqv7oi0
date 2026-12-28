/* ============================================================
   SponsorSlotMap — mapa de lugares de patrocínio (SPONSOR-MAP-01)

   PEDIDO DO DONO, palavra por palavra:
     "temos que ter um jeito de saber onde tem e onde não tem patrocínio
      de maneira fácil e intuitiva. e temos que poder contratar para todas
      as posições. e o dinheiro tem que entrar"

   POR QUE EXISTE
   --------------
   A aba Identidade Comercial mostrava os pontos nas imagens, mas respondia
   "quem está onde" — não "o que está vago". E a contratação vivia em OUTRA
   aba (Mercado e negociação), então descobrir que uma asa estava livre
   exigia cruzar duas telas.

   Este componente é a resposta numa só vista: 25 lugares (1 título + 24
   posições), cada um num cartão com três estados possíveis:

     OCUPADO     tem patrocinador, com nome e valor anual, e o botão
                 "Encerrar" (o contrato pode ser rescindido)
     OFERTA      existe oferta na mesa, com valor e o botão "Aceitar"
     VAGO        ninguém, nem oferta — e o botão "Buscar oferta"

   O dinheiro: o valor anual de cada lugar ocupado aparece no cartão, e o
   total no topo. O total é a soma dos contratos ativos reais — não uma
   estimativa.
   ============================================================ */

import { useMemo, useState } from 'react'
import { ALL_SPONSOR_SLOTS, TITLE_SLOT_ID, type SponsorSlot } from '@/config/sponsorSlotsConfig'
import type { SponsorProposal } from '@/services/sponsorNegotiationService'
import type { SponsorContract } from '@/services/sponsorRevenueService'

const fmtM = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : `US$ ${(v / 1_000_000).toFixed(2)}M`

const CATEGORIA_LABEL: Record<string, string> = {
  PREMIUM: 'Premium',
  PRINCIPAL: 'Principal',
  SECONDARY: 'Secundária',
  SUPPORT: 'Apoio',
}

export interface SponsorSlotMapProps {
  contracts: SponsorContract[]
  proposals: SponsorProposal[]
  teamId: string
  seasonYear: number
  /** Chamado ao aceitar a oferta de um lugar. */
  onAccept: (proposal: SponsorProposal) => void
  /** Chamado ao encerrar o contrato de um lugar. */
  onTerminate: (contract: SponsorContract) => void
  /** Chamado ao pedir oferta para um lugar vago. */
  onRequestOffer: (slot: SponsorSlot) => void
  submitting?: boolean
}

type Estado = 'OCUPADO' | 'OFERTA' | 'VAGO'

interface Linha {
  slot: SponsorSlot
  contrato: SponsorContract | null
  proposta: SponsorProposal | null
  estado: Estado
}

export function SponsorSlotMap({
  contracts,
  proposals,
  teamId,
  seasonYear,
  onAccept,
  onTerminate,
  onRequestOffer,
  submitting = false,
}: SponsorSlotMapProps) {
  const [filtro, setFiltro] = useState<'TODOS' | Estado>('TODOS')

  const linhas: Linha[] = useMemo(() => {
    const ativos = (contracts || []).filter(
      (c) => c.team_id === teamId && c.status === 'ACTIVE' && c.season_year === seasonYear,
    )
    const abertas = (proposals || []).filter((p) => p.teamId === teamId && p.status === 'OPEN')

    return ALL_SPONSOR_SLOTS.map((slot) => {
      // Contrato antigo não tem `slot`: se for MAIN, ocupa o título.
      const contrato =
        ativos.find((c) => c.slot === slot.id) ||
        (slot.id === TITLE_SLOT_ID
          ? ativos.find((c) => c.type === 'MAIN' && !c.slot)
          : undefined) ||
        null
      const proposta = abertas.find((p) => p.slot === slot.id) || null
      const estado: Estado = contrato ? 'OCUPADO' : proposta ? 'OFERTA' : 'VAGO'
      return { slot, contrato: contrato || null, proposta, estado }
    })
  }, [contracts, proposals, teamId, seasonYear])

  const resumo = useMemo(() => {
    const ocupados = linhas.filter((l) => l.estado === 'OCUPADO')
    const comOferta = linhas.filter((l) => l.estado === 'OFERTA')
    const vagos = linhas.filter((l) => l.estado === 'VAGO')
    const receitaAnual = ocupados.reduce((acc, l) => {
      const c = l.contrato
      if (!c) return acc
      if (typeof c.annualValueUsd === 'number') return acc + c.annualValueUsd
      // Contrato antigo sem valor anual: deriva do pagamento por frequência.
      const fixo = Number(c.fixedPaymentUsd) || 0
      if (c.paymentFrequency === 'PER_RACE') return acc + fixo * 24
      if (c.paymentFrequency === 'MONTHLY') return acc + fixo * 12
      return acc + fixo
    }, 0)
    return {
      total: linhas.length,
      ocupados: ocupados.length,
      comOferta: comOferta.length,
      vagos: vagos.length,
      receitaAnual,
    }
  }, [linhas])

  const visiveis = filtro === 'TODOS' ? linhas : linhas.filter((l) => l.estado === filtro)

  // Agrupa por bloco para o olho achar rápido: título, carro, piloto 1, piloto 2.
  const grupos: Array<{ titulo: string; itens: Linha[] }> = [
    { titulo: 'Título da equipe', itens: visiveis.filter((l) => l.slot.id === TITLE_SLOT_ID) },
    { titulo: 'Carro', itens: visiveis.filter((l) => l.slot.id.startsWith('car-')) },
    {
      titulo: 'Macacão — piloto 1',
      itens: visiveis.filter((l) => l.slot.id.startsWith('driver1-')),
    },
    {
      titulo: 'Macacão — piloto 2',
      itens: visiveis.filter((l) => l.slot.id.startsWith('driver2-')),
    },
  ].filter((g) => g.itens.length > 0)

  return (
    <section className="apxsm-root" aria-label="Mapa de lugares de patrocínio">
      {/* Cabeçalho: o número que importa — quantos lugares e quanto entra */}
      <header className="apxsm-head">
        <div className="apxsm-head-main">
          <h3 className="apxsm-title">Lugares de patrocínio</h3>
          <p className="apxsm-sub">
            {resumo.ocupados} de {resumo.total} preenchidos · {resumo.comOferta} com oferta ·{' '}
            {resumo.vagos} vagos
          </p>
        </div>
        <div className="apxsm-head-money">
          <span className="apxsm-money-label">Receita fixa anual</span>
          <strong className="apxsm-money-value">{fmtM(resumo.receitaAnual)}</strong>
        </div>
      </header>

      {/* Filtro por estado — a pergunta "onde falta?" respondida em um clique */}
      <div className="apxsm-filter" role="group" aria-label="Filtrar lugares">
        {(
          [
            ['TODOS', `Todos (${resumo.total})`],
            ['OCUPADO', `Ocupados (${resumo.ocupados})`],
            ['OFERTA', `Com oferta (${resumo.comOferta})`],
            ['VAGO', `Vagos (${resumo.vagos})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFiltro(id)}
            aria-pressed={filtro === id}
            className={filtro === id ? 'apxsm-chip apxsm-chip--on' : 'apxsm-chip'}
          >
            {label}
          </button>
        ))}
      </div>

      {grupos.map((grupo) => (
        <div key={grupo.titulo} className="apxsm-group">
          <h4 className="apxsm-group-title">{grupo.titulo}</h4>
          <ul className="apxsm-grid">
            {grupo.itens.map(({ slot, contrato, proposta, estado }) => (
              <li
                key={slot.id}
                className={`apxsm-card apxsm-card--${estado.toLowerCase()}`}
                data-estado={estado}
              >
                <div className="apxsm-card-top">
                  <span className="apxsm-card-label">{slot.label}</span>
                  <span className={`apxsm-badge apxsm-badge--${estado.toLowerCase()}`}>
                    {estado === 'OCUPADO' ? 'Ocupado' : estado === 'OFERTA' ? 'Oferta' : 'Vago'}
                  </span>
                </div>
                <span className="apxsm-card-surface">{slot.surface}</span>

                {estado === 'OCUPADO' && contrato && (
                  <>
                    <span className="apxsm-card-name">{contrato.sponsorName}</span>
                    <span className="apxsm-card-money">
                      {fmtM(
                        typeof contrato.annualValueUsd === 'number'
                          ? contrato.annualValueUsd
                          : contrato.paymentFrequency === 'PER_RACE'
                            ? Number(contrato.fixedPaymentUsd) * 24
                            : contrato.paymentFrequency === 'MONTHLY'
                              ? Number(contrato.fixedPaymentUsd) * 12
                              : Number(contrato.fixedPaymentUsd),
                      )}
                      /ano
                    </span>
                    <button
                      type="button"
                      className="apxsm-action apxsm-action--danger"
                      disabled={submitting}
                      onClick={() => onTerminate(contrato)}
                    >
                      Encerrar
                    </button>
                  </>
                )}

                {estado === 'OFERTA' && proposta && (
                  <>
                    <span className="apxsm-card-name">{proposta.sponsorName}</span>
                    <span className="apxsm-card-money">{fmtM(proposta.fixedValueAnnual)}/ano</span>
                    <span className="apxsm-card-meta">
                      {proposta.durationYears} {proposta.durationYears === 1 ? 'ano' : 'anos'} ·{' '}
                      {CATEGORIA_LABEL[slot.category] || slot.category}
                    </span>
                    <button
                      type="button"
                      className="apxsm-action apxsm-action--primary"
                      disabled={submitting}
                      onClick={() => onAccept(proposta)}
                    >
                      Aceitar
                    </button>
                  </>
                )}

                {estado === 'VAGO' && (
                  <>
                    <span className="apxsm-card-empty">Sem patrocinador</span>
                    <span className="apxsm-card-meta">
                      {CATEGORIA_LABEL[slot.category] || slot.category} · peso{' '}
                      {slot.valueWeight.toFixed(2)}
                    </span>
                    <button
                      type="button"
                      className="apxsm-action apxsm-action--ghost"
                      disabled={submitting}
                      onClick={() => onRequestOffer(slot)}
                    >
                      Buscar oferta
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}

      {visiveis.length === 0 && <p className="apxsm-empty">Nenhum lugar neste filtro.</p>}
    </section>
  )
}

export default SponsorSlotMap
