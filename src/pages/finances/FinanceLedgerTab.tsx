import { useMemo } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { FinanceSnapshot, LedgerRow } from './financesModel'
import {
  RECEIPT_PAGE_LIMIT,
  buildLedgerRow,
  capEffectLabel,
  cashEffectLabel,
} from './financesModel'
import { movementStyles } from './financesPresentation'

export function FinanceLedgerTab({ snapshot }: { snapshot: FinanceSnapshot }) {
  const rows = useMemo<LedgerRow[]>(
    () =>
      [...snapshot.receipts].sort((a, b) => (a.created < b.created ? 1 : -1)).map(buildLedgerRow),
    [snapshot.receipts],
  )

  return (
    <div className="apx-fin-tab-root">
      <Card className="apx-fin-card">
        <CardHeader>
          <CardTitle className="apx-fin-card-title">Extrato financeiro da carreira</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="apx-fin-block-hint">
            Exibindo as {snapshot.receipts.length} movimentações mais recentes — limite de{' '}
            {RECEIPT_PAGE_LIMIT} registros por consulta para preservar o desempenho. Os totais de
            temporada consideram todas as movimentações, não apenas as listadas aqui.
          </p>
          <div
            className="apx-fin-ledger-scroll"
            role="region"
            aria-label="Lista de movimentações financeiras"
          >
            <table className="apx-fin-ledger">
              <thead>
                <tr>
                  <th scope="col">Data</th>
                  <th scope="col">Movimento</th>
                  <th scope="col">Descrição</th>
                  <th scope="col">Efeito no caixa</th>
                  <th scope="col">Efeito no teto</th>
                  <th scope="col">Situação</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const st = movementStyles(r)
                  return (
                    <tr
                      key={r.receipt.id}
                      className={`apx-fin-ledger-row apx-fin-ledger-row--${st.tone}`}
                    >
                      <td>{r.when}</td>
                      <td>{st.label}</td>
                      <td>{r.description}</td>
                      <td>{cashEffectLabel(r)}</td>
                      <td>{capEffectLabel(r)}</td>
                      <td>
                        {r.isFinancial ? 'Financeiro' : 'Registro operacional'}
                        <span className="apx-fin-idem" title={`Chave: ${r.idempotencyKey || '—'}`}>
                          {r.idempotencyKey || ''}
                        </span>
                      </td>
                    </tr>
                  )
                })}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="apx-fin-ledger-empty">
                      Nenhuma movimentação registrada ainda.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="apx-fin-comp-hint">
            Reserva não é despesa realizada; liberação de reserva não é receita. A chave de
            idempotência de cada lançamento aparece no título da situação, para rastreabilidade.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
