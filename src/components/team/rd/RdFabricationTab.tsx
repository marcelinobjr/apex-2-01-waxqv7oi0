// src/components/team/rd/RdFabricationTab.tsx
// APEX 2.01 — RD-UI-C: FABRICAÇÃO.
//
// Lê o estado industrial REAL do servidor (rd_v2_ui_routes.js):
// capacidade = 2 + Fábrica + Estrutura Industrial, ordens da carreira,
// pontos e quantidades. Não cria mecanismo industrial paralelo: a autorização
// de nova ordem depende do gate INDUSTRIAL_ORDERS_ENABLED, que nasce
// desligado — e quando está desligado o botão fica bloqueado com o motivo.

import { useEffect, useState } from 'react'
import { rdV2Service, type RdV2Fabrication } from '@/services/rdV2Service'

function brl(usd: number): string {
  if (!usd) return 'US$ 0'
  return 'US$ ' + (usd / 1_000_000).toFixed(2) + 'M'
}

const ESTADO_CLASSE: Record<string, string> = {
  COMPLETED: 'apx2rdns-badge--ok',
  DELIVERED: 'apx2rdns-badge--ok',
  CLOSED: 'apx2rdns-badge--ok',
  CANCELLED: 'apx2rdns-badge--muted',
  PENDING: 'apx2rdns-badge--warn',
  RUNNING: 'apx2rdns-badge--tech',
  IN_PROGRESS: 'apx2rdns-badge--tech',
}

export function RdFabricationTab({ careerId }: { careerId: string }) {
  const [data, setData] = useState<RdV2Fabrication | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    setLoading(true)
    setError(null)
    rdV2Service
      .fabrication(careerId)
      .then((r) => {
        if (vivo) setData(r)
      })
      .catch((e: unknown) => {
        if (vivo) setError(e instanceof Error ? e.message : 'Falha ao carregar a fabricação.')
      })
      .finally(() => {
        if (vivo) setLoading(false)
      })
    return () => {
      vivo = false
    }
  }, [careerId])

  if (loading) {
    return (
      <div className="apx2rdns-state" role="status" aria-live="polite">
        <p className="apx2rdns-state__title">Carregando fabricação…</p>
        <p className="apx2rdns-state__text">Consultando capacidade industrial e ordens.</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="apx2rdns-state apx2rdns-state--error" role="alert">
        <p className="apx2rdns-state__title">Fabricação indisponível</p>
        <p className="apx2rdns-state__text">{error}</p>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="apx2rdns-state">
        <p className="apx2rdns-state__title">Sem dados</p>
        <p className="apx2rdns-state__text">A carreira não retornou estado industrial.</p>
      </div>
    )
  }

  return (
    <div className="apx2rdns-module">
      <div className="apx2rdns-grid apx2rdns-grid--3">
        <div className="apx2rdns-metric apx2rdns-metric--tech">
          <span className="apx2rdns-metric__label">Capacidade industrial</span>
          <span className="apx2rdns-metric__value">{data.capability_total}</span>
          <span className="apx2rdns-metric__hint">2 + Fábrica + Estrutura Industrial</span>
        </div>
        <div className="apx2rdns-metric apx2rdns-metric--warn">
          <span className="apx2rdns-metric__label">Comprometida</span>
          <span className="apx2rdns-metric__value">{data.capability_committed}</span>
          <span className="apx2rdns-metric__hint">em ordens ativas</span>
        </div>
        <div className="apx2rdns-metric apx2rdns-metric--ok">
          <span className="apx2rdns-metric__label">Livre</span>
          <span className="apx2rdns-metric__value">{data.capability_free}</span>
          <span className="apx2rdns-metric__hint">disponível para nova ordem</span>
        </div>
      </div>

      <div className="apx2rdns-state apx2rdns-state--warn" role="status">
        <p className="apx2rdns-state__title">
          {data.can_authorize ? 'Autorização industrial ativa' : 'Autorização industrial bloqueada'}
        </p>
        <p className="apx2rdns-state__text">
          {data.blocked_reason ??
            'A autorização de novas ordens está liberada, mas a criação continua sendo feita pelos fluxos industriais existentes.'}
        </p>
      </div>

      {data.data_warning && (
        <div className="apx2rdns-state apx2rdns-state--error" role="alert">
          <p className="apx2rdns-state__title">Aviso de leitura</p>
          <p className="apx2rdns-state__text">{data.data_warning}</p>
        </div>
      )}

      <section aria-label="Ordens industriais">
        <h3 className="apx2rdns-card__title">Ordens ({data.orders.length})</h3>
        {data.orders.length === 0 ? (
          <div className="apx2rdns-state">
            <p className="apx2rdns-state__title">Nenhuma ordem registrada</p>
            <p className="apx2rdns-state__text">
              Não há ordem de fabricação ou revisão nesta carreira. Uma especificação tecnológica
              não é peça física: ela precisa de ordem, capacidade e entrega antes de existir no
              estoque.
            </p>
          </div>
        ) : (
          <div className="apx2rdns-table-wrap">
            <table className="apx2rdns-table">
              <thead>
                <tr>
                  <th>Tipo</th>
                  <th>Componente</th>
                  <th>Especificação</th>
                  <th>Prioridade</th>
                  <th>Pontos</th>
                  <th>Autorizado</th>
                  <th>Entregue</th>
                  <th>Investimento</th>
                  <th>Previsão</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {data.orders.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <span className="apx2rdns-badge apx2rdns-badge--tech">{o.kind}</span>
                    </td>
                    <td>{o.component_label || '—'}</td>
                    <td style={{ fontFamily: 'var(--ds-font-numeric)' }}>
                      {o.specification_id || '—'}
                    </td>
                    <td className="apx2rdns-num">{o.priority}</td>
                    <td className="apx2rdns-num">
                      {o.points_processed}/{o.points_required}
                    </td>
                    <td className="apx2rdns-num">{o.quantity_authorized}</td>
                    <td className="apx2rdns-num">{o.quantity_delivered}</td>
                    <td className="apx2rdns-num">{brl(o.investment)}</td>
                    <td className="apx2rdns-num">
                      {o.forecast_gps ? 'GP ' + o.forecast_gps : '—'}
                    </td>
                    <td>
                      <span
                        className={
                          'apx2rdns-badge ' + (ESTADO_CLASSE[o.state] ?? 'apx2rdns-badge--muted')
                        }
                      >
                        {o.state || '—'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="apx2rdns-sub" style={{ fontSize: '0.6875rem' }}>
        Pesquisa tecnológica, autorização financeira, fabricação física, entrega ao estoque e
        instalação são etapas distintas. Esta aba apenas apresenta o estado — não fabrica nem
        instala nada automaticamente.
      </p>
    </div>
  )
}
