import { useMemo } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { SponsorNegotiationPanel } from '@/components/career/SponsorNegotiationPanel'
import type { FinanceSnapshot } from './financesModel'

interface Props {
  snapshot: FinanceSnapshot
  proposals: FinanceSnapshot['sponsorProposals']
  onProposalsUpdated: (state: FinanceSnapshot['state']) => void
}

/** Aba "Mercado e negociação" — painel único de ofertas, em largura total. */
export function FinanceMarketTab({ snapshot, proposals, onProposalsUpdated }: Props) {
  const currentRound = useMemo(() => snapshot.currentRound, [snapshot.currentRound])

  const openCount = proposals.filter((p) => p.status === 'OPEN').length
  const mainCount = proposals.filter((p) => p.sponsorType === 'MAIN').length

  return (
    <div className="apx-fin-tab-root">
      <Card className="apx-fin-card">
        <CardHeader>
          <CardTitle className="apx-fin-card-title">Ofertas de patrocínio</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="apx-fin-block-hint">
            {openCount} oferta(s) aberta(s), das quais {mainCount} para o posto de patrocinador
            principal. Ofertas abertas não compõem os totais dos contratos ativos nem o caixa.
          </p>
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
  )
}
