import { useMemo } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { SponsorNegotiationPanel } from '@/components/career/SponsorNegotiationPanel'
import type { FinanceSnapshot } from './financesModel'
import { proposalStatusLabel } from './financesModel'

interface Props {
  snapshot: FinanceSnapshot
  proposals: FinanceSnapshot['sponsorProposals']
  onProposalsUpdated: (state: FinanceSnapshot['state']) => void
}

export function FinanceMarketTab({ snapshot, proposals, onProposalsUpdated }: Props) {
  const currentRound = useMemo(() => snapshot.currentRound, [snapshot.currentRound])

  const openCount = proposals.filter((p) => p.status === 'OPEN').length
  const mainCount = proposals.filter((p) => p.sponsorType === 'MAIN').length

  return (
    <div className="apx-fin-tab-root">
      <div className="apx-fin-grid-2">
        <Card className="apx-fin-card">
          <CardHeader>
            <CardTitle className="apx-fin-card-title">Comparação legível das ofertas</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="apx-fin-block-hint">
              Ofertas abertas não entram nos totais dos contratos ativos. {openCount} oferta(s)
              aberta(s), das quais {mainCount} para o posto de patrocinador principal.
            </p>
            <ul className="apx-fin-composition">
              {proposals.map((p) => (
                <li key={p.id} className="apx-fin-comp-line">
                  <span className="apx-fin-comp-label">
                    {p.sponsorName}
                    <span className="apx-fin-badge apx-fin-badge--sub">
                      {p.sponsorType === 'MAIN' ? 'Proposta principal' : 'Proposta secundária'}
                    </span>
                  </span>
                  <span className="apx-fin-comp-value">{proposalStatusLabel(p)}</span>
                  <span className="apx-fin-comp-hint">
                    Valor fixo anual:{' '}
                    {p.fixedValueAnnual
                      ? `US$ ${p.fixedValueAnnual.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`
                      : '—'}{' '}
                    · duração: {p.durationYears || '—'} temporada(s)
                  </span>
                </li>
              ))}
              {proposals.length === 0 && (
                <li className="apx-fin-block-hint">
                  Nenhuma oportunidade comercial disponível neste momento.
                </li>
              )}
            </ul>
            <p className="apx-fin-comp-hint">
              Temporada de início, frequência de pagamentos, tipo de vínculo (contratação, renovação
              ou renegociação) e relação com o contrato principal ativo aparecem nos termos quando
              existirem nos dados — onde a informação não existir, indicamos ausência em vez de
              inventar condições.
            </p>
          </CardContent>
        </Card>

        <div className="apx-fin-col">
          <Card className="apx-fin-card apx-fin-card--wide">
            <CardHeader>
              <CardTitle className="apx-fin-card-title">Negociar proposta</CardTitle>
            </CardHeader>
            <CardContent>
              <SponsorNegotiationPanel
                career={snapshot.career}
                careerState={snapshot.state}
                proposals={proposals}
                currentRound={currentRound}
                onProposalUpdated={onProposalsUpdated}
              />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
