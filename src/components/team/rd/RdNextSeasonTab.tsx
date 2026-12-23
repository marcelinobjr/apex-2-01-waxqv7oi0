// src/components/team/rd/RdNextSeasonTab.tsx
// APEX 2.01 — RD-UI-D: PRÓXIMA TEMPORADA.
//
// REGRA DESTA TELA: ela não calcula economia. Custo, prazo, potencial, risco,
// capacidade e compatibilidade chegam prontos do servidor (rd_v2_ui_routes.js).
// O componente só decide como APRESENTAR e o que está bloqueado.
//
// A aba existe desde o início da temporada, mesmo antes da liberação: o
// planejamento aparece bloqueado com o marco de liberação explícito.
//
// Nada aqui revela resultado futuro: o conceito do projeto em andamento só
// mostra deltas DEPOIS do congelamento, e o servidor é quem decide isso.

import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  rdV2Service,
  RD_V2_ATTRIBUTE_LABELS,
  type RdPhilosophy,
  type RdV2AnnualStatus,
  type RdV2Regulation,
} from '@/services/rdV2Service'

const ARQUIVO_CONCEITO = '/APEX_Monoposto_Conceito.jpg'

const AREA_LABELS: Record<string, string> = {
  aerodinamica: 'Aerodinâmica',
  chassi_suspensao: 'Chassi e suspensão',
  transmissao_freios: 'Transmissão e freios',
  integracao_pu: 'Integração da PU',
  gestao_termica: 'Gestão térmica',
  confiabilidade: 'Confiabilidade',
  pneus: 'Pneus',
}

function brl(usd: number): string {
  if (!usd) return 'US$ 0'
  return 'US$ ' + (usd / 1_000_000).toFixed(1) + 'M'
}

function pct(v: number): string {
  return (v * 100).toFixed(1) + '%'
}

// Saldo vem do servidor (finance.cash_free / finance.cap_free). Se não chegar
// como número finito, exibe "Indisponível" — ausência nunca vira saldo zero.
function formatAvailableBalance(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? brl(value) : 'Indisponível'
}

function NaturezaBadge({ natureza }: { natureza: RdV2Regulation['natureza'] }) {
  if (natureza === 'GRANDE_MUDANCA') {
    return <span className="apx2rdns-badge apx2rdns-badge--bad">Grande mudança</span>
  }
  if (natureza === 'REVISAO_PARCIAL') {
    return <span className="apx2rdns-badge apx2rdns-badge--warn">Revisão parcial</span>
  }
  return <span className="apx2rdns-badge apx2rdns-badge--muted">Estabilidade</span>
}

function RegulamentoBloco({
  titulo,
  vigente,
  alvo,
  anunciado,
}: {
  titulo: string
  vigente: RdV2Regulation | null
  alvo: RdV2Regulation | null
  anunciado: boolean
}) {
  if (!vigente && !alvo) {
    return (
      <div className="apx2rdns-card apx2rdns-card--tight">
        <h4 className="apx2rdns-card__title">{titulo}</h4>
        <p className="apx2rdns-state__text">Regulamento indisponível para esta temporada.</p>
      </div>
    )
  }
  return (
    <div className="apx2rdns-card apx2rdns-card--tight">
      <h4 className="apx2rdns-card__title">{titulo}</h4>
      <div className="apx2rdns-reg">
        <div className="apx2rdns-reg__head">
          <span className="apx2rdns-reg__code">{vigente?.codigo ?? '—'}</span>
          <span className="apx2rdns-reg__arrow">→</span>
          <span className="apx2rdns-reg__code">{alvo?.codigo ?? '—'}</span>
          {alvo && <NaturezaBadge natureza={alvo.natureza} />}
        </div>
        <dl className="apx2rdns-phil__row">
          <dt>Vigência do atual</dt>
          <dd>{vigente ? vigente.inicio_vigencia + '–' + vigente.fim_vigencia : '—'}</dd>
        </dl>
        <dl className="apx2rdns-phil__row">
          <dt>Anúncio do próximo</dt>
          <dd>{alvo ? alvo.anuncio : '—'}</dd>
        </dl>
        <dl className="apx2rdns-phil__row">
          <dt>Situação</dt>
          <dd>
            {anunciado ? (
              <span className="apx2rdns-badge apx2rdns-badge--ok">Anunciado</span>
            ) : (
              <span className="apx2rdns-badge apx2rdns-badge--warn">Ainda não anunciado</span>
            )}
          </dd>
        </dl>
        {alvo && alvo.areas_afetadas.length > 0 && (
          <div className="apx2rdns-reg__areas">
            {alvo.areas_afetadas.map((a) => (
              <span key={a} className="apx2rdns-badge apx2rdns-badge--tech">
                {AREA_LABELS[a] ?? a}
              </span>
            ))}
          </div>
        )}
        {alvo && alvo.exige_conceito_novo && (
          <p className="apx2rdns-state__text" style={{ margin: 0 }}>
            Exige um conceito novo. A continuidade não é permitida nesta transição.
          </p>
        )}
      </div>
    </div>
  )
}

export function RdNextSeasonTab({ careerId }: { careerId: string }) {
  const [data, setData] = useState<RdV2AnnualStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [escolha, setEscolha] = useState<RdPhilosophy | null>(null)
  const [busy, setBusy] = useState(false)
  const [imgOk, setImgOk] = useState(true)

  useEffect(() => {
    let vivo = true
    setLoading(true)
    setError(null)
    rdV2Service
      .annualStatus(careerId)
      .then((r) => {
        if (vivo) setData(r)
      })
      .catch((e: unknown) => {
        if (vivo)
          setError(e instanceof Error ? e.message : 'Falha ao carregar a próxima temporada.')
      })
      .finally(() => {
        if (vivo) setLoading(false)
      })
    return () => {
      vivo = false
    }
  }, [careerId])

  const bloqueio = useMemo(() => {
    if (!data) return null
    if (data.total_gps === 0) {
      return 'A temporada ainda não tem calendário oficial definido.'
    }
    if (!data.unlocked) {
      return (
        'Planejamento bloqueado para contratação: libera após o GP ' +
        (data.unlocked_after_gp ?? '—') +
        '. GPs oficiais encerrados: ' +
        data.gps_official_closed +
        ' de ' +
        (data.unlocked_after_gp ?? 0) +
        ' necessários.'
      )
    }
    return null
  }, [data])

  async function iniciar(fil: RdPhilosophy) {
    if (!data) return
    setBusy(true)
    setEscolha(fil)
    try {
      await rdV2Service.startAnnual(careerId, fil)
      toast.success('Programa anual iniciado.')
      const r = await rdV2Service.annualStatus(careerId)
      setData(r)
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível iniciar o programa anual.')
      // recarrega para refletir bloqueio real do servidor
      try {
        setData(await rdV2Service.annualStatus(careerId))
      } catch {
        /* mantém o estado atual */
      }
    } finally {
      setBusy(false)
      setEscolha(null)
    }
  }

  if (loading) {
    return (
      <div className="apx2rdns-state" role="status" aria-live="polite">
        <p className="apx2rdns-state__title">Carregando próxima temporada…</p>
        <p className="apx2rdns-state__text">Consultando regulamento, liberação e projeto anual.</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="apx2rdns-state apx2rdns-state--error" role="alert">
        <p className="apx2rdns-state__title">Não foi possível carregar a próxima temporada</p>
        <p className="apx2rdns-state__text">{error}</p>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="apx2rdns-state">
        <p className="apx2rdns-state__title">Sem dados</p>
        <p className="apx2rdns-state__text">
          A carreira não retornou estado para a próxima temporada.
        </p>
      </div>
    )
  }

  const ativo = data.active_project

  return (
    <div className="apx2rdns-module">
      {/* ------------------------------------------------ cabeçalho conceitual */}
      <section className="apx2rdns-hero" aria-label="Conceito do monoposto">
        <div>
          <p className="apx2rdns-kicker">Programa anual · conceito</p>
          <div className="apx2rdns-hero__season">
            {data.season_current} → {data.season_target}
          </div>
          <p className="apx2rdns-sub">
            O monoposto da temporada seguinte é decidido agora, com o regulamento{' '}
            {data.regulations.CHASSI.alvo?.codigo ?? '—'} e orçamento próprio. Nada disso altera o
            carro atual — a promoção do conceito acontece na virada de temporada.
          </p>
          <div className="apx2rdns-grid apx2rdns-grid--3" style={{ marginTop: '0.75rem' }}>
            <div className="apx2rdns-metric apx2rdns-metric--tech">
              <span className="apx2rdns-metric__label">GPs oficiais encerrados</span>
              <span className="apx2rdns-metric__value">
                {data.gps_official_closed}
                <span style={{ fontSize: '0.875rem', color: 'hsl(var(--ds-text-muted))' }}>
                  {' '}
                  / {data.total_gps || '—'}
                </span>
              </span>
              <span className="apx2rdns-metric__hint">Sprint não conta como GP para liberação</span>
            </div>
            <div
              className={
                'apx2rdns-metric ' +
                (data.unlocked ? 'apx2rdns-metric--ok' : 'apx2rdns-metric--warn')
              }
            >
              <span className="apx2rdns-metric__label">Liberação</span>
              <span className="apx2rdns-metric__value">
                {data.unlocked ? 'LIBERADO' : 'GP ' + (data.unlocked_after_gp ?? '—')}
              </span>
              <span className="apx2rdns-metric__hint">metade do calendário (ceil)</span>
            </div>
            <div className="apx2rdns-metric">
              <span className="apx2rdns-metric__label">Caixa livre</span>
              <span className="apx2rdns-metric__value">
                {formatAvailableBalance(data.finance?.cash_free)}
              </span>
              <span className="apx2rdns-metric__hint">
                teto livre {formatAvailableBalance(data.finance?.cap_free)}
              </span>
            </div>
          </div>
        </div>

        <figure className="apx2rdns-hero__figure">
          {imgOk ? (
            <img
              className="apx2rdns-hero__img"
              src={ARQUIVO_CONCEITO}
              alt="Representação do monoposto conceitual da próxima temporada"
              onError={() => setImgOk(false)}
            />
          ) : (
            <div className="apx2rdns-hero__placeholder">
              Arte do monoposto conceitual indisponível neste ambiente.
              <br />
              A imagem original não foi alterada.
            </div>
          )}
        </figure>
      </section>

      {/* ------------------------------------------------------- regulamentos */}
      <section aria-label="Regulamentos">
        <h3 className="apx2rdns-card__title">Regulamento</h3>
        <div className="apx2rdns-grid apx2rdns-grid--2">
          <RegulamentoBloco
            titulo="Chassi"
            vigente={data.regulations.CHASSI.vigente}
            alvo={data.regulations.CHASSI.alvo}
            anunciado={data.regulations.CHASSI.anunciado}
          />
          <RegulamentoBloco
            titulo="Unidade de potência"
            vigente={data.regulations.PU.vigente}
            alvo={data.regulations.PU.alvo}
            anunciado={data.regulations.PU.anunciado}
          />
        </div>
      </section>

      {/* ----------------------------------------------- bloqueio / liberação */}
      {bloqueio && !ativo && (
        <div className="apx2rdns-state apx2rdns-state--warn" role="status">
          <p className="apx2rdns-state__title">Planejamento bloqueado</p>
          <p className="apx2rdns-state__text">{bloqueio}</p>
          <div className="apx2rdns-bar" style={{ width: '100%', marginTop: '0.25rem' }}>
            <div
              className="apx2rdns-bar__fill apx2rdns-bar__fill--warn"
              style={{
                width:
                  (data.unlocked_after_gp
                    ? Math.min(
                        100,
                        Math.round((data.gps_official_closed / data.unlocked_after_gp) * 100),
                      )
                    : 0) + '%',
              }}
            />
          </div>
        </div>
      )}

      {/* ------------------------------------------------- projeto em andamento */}
      {ativo && (
        <section aria-label="Projeto anual em andamento">
          <h3 className="apx2rdns-card__title">Projeto em andamento</h3>
          <div className="apx2rdns-card">
            <div className="apx2rdns-grid apx2rdns-grid--4">
              <div className="apx2rdns-metric apx2rdns-metric--tech">
                <span className="apx2rdns-metric__label">Filosofia</span>
                <span className="apx2rdns-metric__value" style={{ fontSize: '1rem' }}>
                  {ativo.philosophy}
                </span>
                <span className="apx2rdns-metric__hint">regulamento {ativo.regulation_code}</span>
              </div>
              <div className="apx2rdns-metric">
                <span className="apx2rdns-metric__label">Progresso</span>
                <span className="apx2rdns-metric__value">{ativo.progress_pct}%</span>
                <span className="apx2rdns-metric__hint">
                  {ativo.gps_processed} de {ativo.duration_gps} GPs
                </span>
              </div>
              <div className="apx2rdns-metric">
                <span className="apx2rdns-metric__label">Investimento</span>
                <span className="apx2rdns-metric__value">{brl(ativo.authorized_investment)}</span>
                <span className="apx2rdns-metric__hint">
                  consumido {brl(ativo.consumed_investment)}
                </span>
              </div>
              <div className="apx2rdns-metric apx2rdns-metric--warn">
                <span className="apx2rdns-metric__label">Reserva ainda não consumida</span>
                <span className="apx2rdns-metric__value">{brl(ativo.reserved_investment)}</span>
                <span className="apx2rdns-metric__hint">
                  congelamento previsto no GP {ativo.forecast_freeze_gp}
                </span>
              </div>
            </div>

            <div style={{ marginTop: '0.75rem' }}>
              <div className="apx2rdns-bar" style={{ height: '8px' }}>
                <div
                  className="apx2rdns-bar__fill"
                  style={{ width: ativo.progress_pct + '%' }}
                  role="progressbar"
                  aria-valuenow={ativo.progress_pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                />
              </div>
            </div>

            <details className="apx2rdns-disclosure" style={{ marginTop: '0.75rem' }}>
              <summary>Progresso por área de engenharia</summary>
              <div className="apx2rdns-disclosure__body">
                <p style={{ marginTop: 0 }}>
                  O servidor mede o progresso do programa como um todo. A divisão por área abaixo é
                  derivada desse total e não uma medição independente.
                </p>
                {ativo.area_progress.map((a) => (
                  <div key={a.id} className="apx2rdns-bar-row">
                    <span className="apx2rdns-bar-row__label">{AREA_LABELS[a.id] ?? a.id}</span>
                    <span className="apx2rdns-bar-row__bar">
                      <span className="apx2rdns-bar">
                        <span
                          className="apx2rdns-bar__fill"
                          style={{ display: 'block', width: a.pct + '%' }}
                        />
                      </span>
                    </span>
                    <span className="apx2rdns-bar-row__val">{a.pct}%</span>
                  </div>
                ))}
              </div>
            </details>

            {ativo.reports.length > 0 && (
              <details className="apx2rdns-disclosure" style={{ marginTop: '0.5rem' }}>
                <summary>Relatórios técnicos ({ativo.reports.length})</summary>
                <div className="apx2rdns-disclosure__body">
                  {ativo.reports.map((r, i) => (
                    <p key={i} style={{ margin: '0.25rem 0' }}>
                      <strong>{r.text}</strong> — precisão {r.precision}/5
                    </p>
                  ))}
                </div>
              </details>
            )}

            {ativo.concept_result && (
              <p className="apx2rdns-state__text" style={{ marginTop: '0.5rem' }}>
                Resultado do conceito disponível apenas após o congelamento.
              </p>
            )}
          </div>
        </section>
      )}

      {/* --------------------------------------------------------- filosofias */}
      {!ativo && (
        <section aria-label="Filosofias de desenvolvimento">
          <h3 className="apx2rdns-card__title">Filosofia de desenvolvimento</h3>
          <div className="apx2rdns-phil-grid">
            {data.philosophies.map((f) => (
              <div
                key={f.id}
                className="apx2rdns-phil"
                data-disabled={!f.disponivel}
                data-selected={escolha === f.id}
              >
                <h4 className="apx2rdns-phil__name">{f.label}</h4>
                <dl className="apx2rdns-phil__row">
                  <dt>Custo</dt>
                  <dd>{brl(f.investimento)}</dd>
                </dl>
                <dl className="apx2rdns-phil__row">
                  <dt>Prazo</dt>
                  <dd>{f.prazo_ajustado === 0 ? '—' : f.prazo_ajustado + ' GPs'}</dd>
                </dl>
                <dl className="apx2rdns-phil__row">
                  <dt>Potencial por atributo</dt>
                  <dd>
                    {f.id === 'CONTINUIDADE'
                      ? 'sem ganho'
                      : f.potencial_medio.toFixed(1) + ' (teto ' + f.envelope_max + ')'}
                  </dd>
                </dl>
                <dl className="apx2rdns-phil__row">
                  <dt>Risco de conceito</dt>
                  <dd
                    className={f.risco_conceito > 0.2 ? 'apx2rdns-delta apx2rdns-delta--neg' : ''}
                  >
                    {f.risco_conceito === 0 ? '—' : pct(f.risco_conceito)}
                  </dd>
                </dl>
                <dl className="apx2rdns-phil__row">
                  <dt>Compatível</dt>
                  <dd>
                    {f.compativel_regulamento ? (
                      <span className="apx2rdns-badge apx2rdns-badge--ok">sim</span>
                    ) : (
                      <span className="apx2rdns-badge apx2rdns-badge--bad">não</span>
                    )}
                  </dd>
                </dl>
                <button
                  type="button"
                  className="apx2rdns-phil__choose"
                  disabled={!f.disponivel || busy}
                  onClick={() => void iniciar(f.id)}
                >
                  {busy && escolha === f.id ? 'Contratando…' : 'Contratar'}
                </button>
                {!f.disponivel && f.motivo_indisponivel && (
                  <p className="apx2rdns-phil__blocked">{f.motivo_indisponivel}</p>
                )}
              </div>
            ))}
          </div>
          <p className="apx2rdns-sub" style={{ marginTop: '0.5rem' }}>
            O potencial é o resultado médio esperado por atributo dentro do envelope aprovado — não
            é ganho garantido nem teto de todos os atributos.
          </p>
        </section>
      )}

      {/* ------------------------------------------------------- histórico */}
      {data.projects_history.length > 0 && (
        <details className="apx2rdns-disclosure">
          <summary>Histórico de projetos anuais ({data.projects_history.length})</summary>
          <div className="apx2rdns-disclosure__body">
            <div className="apx2rdns-table-wrap">
              <table className="apx2rdns-table">
                <thead>
                  <tr>
                    <th>Temporada-alvo</th>
                    <th>Filosofia</th>
                    <th>Regulamento</th>
                    <th>Estado</th>
                    <th>Investido</th>
                    <th>Consumido</th>
                  </tr>
                </thead>
                <tbody>
                  {data.projects_history.map((p) => (
                    <tr key={p.id}>
                      <td>{p.target_season}</td>
                      <td>{p.philosophy}</td>
                      <td>{p.regulation_code}</td>
                      <td>
                        <span className="apx2rdns-badge apx2rdns-badge--muted">{p.state}</span>
                      </td>
                      <td className="apx2rdns-num">{brl(p.authorized_investment)}</td>
                      <td className="apx2rdns-num">{brl(p.consumed_investment)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </details>
      )}

      {/* -------------------------------------------------------- rodapé */}
      <p className="apx2rdns-sub" style={{ fontSize: '0.6875rem' }}>
        Gates: ciclos {data.gates.cycles ? 'ligados' : 'desligados'} · programa anual{' '}
        {data.gates.annual ? 'ligado' : 'desligado'}. Com os gates desligados a contratação falha
        com segurança e nada é gravado.
      </p>
    </div>
  )
}
