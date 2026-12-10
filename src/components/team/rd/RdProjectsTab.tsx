// src/components/team/rd/RdProjectsTab.tsx
// APEX 2.01 — RD-UI: aba PROJETOS (V2).
//
// O QUE ESTE COMPONENTE NÃO FAZ (de propósito):
//   - não calcula custo, prazo, pontos, probabilidade nem capacidade;
//   - não reproduz sorteio;
//   - não cria motor de pesquisa.
// Tudo vem do servidor. Quando uma rota falha, o painel diz que está
// indisponível — não inventa valor.
//
// Mantém o caminho legado: se o gate V2 estiver desligado, a contratação V2
// recusa e a aba informa claramente, sem quebrar a tela.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  rdV2Service,
  RD_V2_ATTRIBUTE_LABELS,
  type RdV2Catalog,
  type RdV2Preview,
  type RdV2Project,
} from '@/services/rdV2Service'

type Estado = 'loading' | 'ready' | 'error'

function formatUsd(v: number): string {
  if (!Number.isFinite(v)) return '—'
  return `US$ ${(v / 1_000_000).toFixed(1)}M`
}

function EstadoSelo({ project }: { project: RdV2Project }) {
  const mapa: Record<string, { label: string; tone: string }> = {
    RESERVED: { label: 'Reservado', tone: 'is-info' },
    IN_PROGRESS: { label: 'Em desenvolvimento', tone: 'is-info' },
    INSTALLED: { label: 'Instalado', tone: 'is-ok' },
    COMPLETED: { label: 'Concluído', tone: 'is-ok' },
    FAILED: { label: 'Falhou', tone: 'is-bad' },
    CANCELLED: { label: 'Cancelado', tone: 'is-off' },
    DESIGNED: { label: 'Projetado', tone: 'is-info' },
  }
  const e = mapa[project.state] || { label: project.state || '—', tone: 'is-off' }
  return <span className={cn('apx2rdns-badge', e.tone)}>{e.label}</span>
}

export function RdProjectsTab({ careerId }: { careerId: string }) {
  const [estado, setEstado] = useState<Estado>('loading')
  const [erro, setErro] = useState('')
  const [catalogo, setCatalogo] = useState<RdV2Catalog | null>(null)
  const [projetos, setProjetos] = useState<RdV2Project[]>([])

  // formulário de contratação
  const [familia, setFamilia] = useState('')
  const [atributos, setAtributos] = useState<string[]>([])
  const [tier, setTier] = useState('T2')
  const [estrategia, setEstrategia] = useState('EQUILIBRADA')
  const [predecessor, setPredecessor] = useState('')
  const [predecessores, setPredecessores] = useState<
    { id: string; label: string; version: number }[]
  >([])
  const [resumo, setResumo] = useState<RdV2Preview | null>(null)
  const [busy, setBusy] = useState(false)

  const carregar = useCallback(async () => {
    setEstado('loading')
    setErro('')
    try {
      const [cat, proj] = await Promise.all([rdV2Service.catalog(), rdV2Service.projects(careerId)])
      setCatalogo(cat)
      setProjetos(proj.projects)
      setEstado('ready')
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao consultar projetos de P&D.')
      setEstado('error')
    }
  }, [careerId])

  useEffect(() => {
    void carregar()
  }, [carregar])

  // atributos disponíveis dependem da família (compatibilidade vem do servidor)
  const familiaAtual = useMemo(
    () => catalogo?.families.find((f) => f.id === familia) ?? null,
    [catalogo, familia],
  )

  // predecessoras da mesma família
  useEffect(() => {
    if (!familia) {
      setPredecessores([])
      setPredecessor('')
      return
    }
    let vivo = true
    rdV2Service
      .specifications(careerId)
      .then((r) => {
        if (!vivo) return
        const daFamilia = (r.by_family[familia] || [])
          .slice()
          .sort((a, b) => b.version_number - a.version_number)
          .map((s) => ({
            id: s.specification_id,
            version: s.version_number,
            label: `${s.version_label} · ${s.release_state}`,
          }))
        setPredecessores(daFamilia)
      })
      .catch(() => {
        if (vivo) setPredecessores([])
      })
    return () => {
      vivo = false
    }
  }, [careerId, familia])

  const alternarAtributo = (a: string) => {
    setAtributos((atual) => (atual.includes(a) ? atual.filter((x) => x !== a) : [...atual, a]))
    setResumo(null)
  }

  const pedirResumo = async () => {
    if (!familia || atributos.length === 0) {
      toast.error('Escolha a família física e pelo menos um atributo compatível.')
      return
    }
    setBusy(true)
    try {
      const r = await rdV2Service.previewProject({
        career_id: careerId,
        family: familia,
        attributes: atributos,
        tier,
        risk_strategy: estrategia,
      })
      setResumo(r)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Falha ao calcular o resumo.')
    } finally {
      setBusy(false)
    }
  }

  const contratar = async () => {
    if (!resumo) return
    setBusy(true)
    try {
      await rdV2Service.proposeProject({
        career_id: careerId,
        family: familia,
        attributes: atributos,
        predecessor_specification_id: predecessor || null,
        tier,
        risk_strategy: estrategia,
      })
      toast.success('Projeto contratado e orçamento reservado pelo servidor.')
      setResumo(null)
      setAtributos([])
      setPredecessor('')
      await carregar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Falha ao contratar o projeto.')
    } finally {
      setBusy(false)
    }
  }

  if (estado === 'loading') {
    return (
      <div className="apx2rdns-state" role="status" aria-live="polite">
        <p className="apx2rdns-state__title">Carregando projetos de P&amp;D…</p>
        <p className="apx2rdns-state__text">Consultando o servidor.</p>
      </div>
    )
  }
  if (estado === 'error') {
    return (
      <div className="apx2rdns-state apx2rdns-state--error" role="alert">
        <p className="apx2rdns-state__title">Projetos indisponíveis</p>
        <p className="apx2rdns-state__text">{erro}</p>
        <Button variant="outline" size="sm" onClick={() => void carregar()}>
          Tentar novamente
        </Button>
      </div>
    )
  }

  const ativos = projetos.filter((p) => p.active)
  const encerrados = projetos.filter((p) => !p.active)

  return (
    <div className="apx2rdns-projects">
      <section className="apx2rdns-panel" aria-labelledby="rdns-novo">
        <header className="apx2rdns-panel__head">
          <h3 id="rdns-novo" className="apx2rdns-panel__title">
            Novo projeto
          </h3>
          <p className="apx2rdns-panel__hint">
            Custo, prazo e probabilidades são definidos pelo servidor a partir do tier.
          </p>
        </header>

        <div className="apx2rdns-field-grid">
          <div className="apx2rdns-field">
            <label htmlFor="rdns-familia">Família física</label>
            <select
              id="rdns-familia"
              className="apx2rdns-select"
              value={familia}
              onChange={(e) => {
                setFamilia(e.target.value)
                setAtributos([])
                setResumo(null)
              }}
            >
              <option value="">Selecione…</option>
              {catalogo?.families.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>

          <div className="apx2rdns-field">
            <label htmlFor="rdns-tier">Tier</label>
            <select
              id="rdns-tier"
              className="apx2rdns-select"
              value={tier}
              onChange={(e) => {
                setTier(e.target.value)
                setResumo(null)
              }}
            >
              {catalogo?.tiers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.id} · {formatUsd(t.cost)} · {t.rounds} GP(s)
                </option>
              ))}
            </select>
          </div>

          <div className="apx2rdns-field">
            <label htmlFor="rdns-estrategia">Estratégia</label>
            <select
              id="rdns-estrategia"
              className="apx2rdns-select"
              value={estrategia}
              onChange={(e) => {
                setEstrategia(e.target.value)
                setResumo(null)
              }}
            >
              {catalogo?.strategies.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <div className="apx2rdns-field">
            <label htmlFor="rdns-pred">Especificação predecessora</label>
            <select
              id="rdns-pred"
              className="apx2rdns-select"
              value={predecessor}
              onChange={(e) => setPredecessor(e.target.value)}
              disabled={!familia || predecessores.length === 0}
            >
              <option value="">
                {familia && predecessores.length === 0
                  ? 'Nenhuma versão nesta família'
                  : 'Sem predecessora (primeira versão)'}
              </option>
              {predecessores.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {familiaAtual && (
          <div className="apx2rdns-field apx2rdns-field--wide">
            <span className="apx2rdns-field__label">Atributos tecnologicamente compatíveis</span>
            <div className="apx2rdns-chips">
              {familiaAtual.attributes.map((a) => {
                const on = atributos.includes(a)
                return (
                  <button
                    key={a}
                    type="button"
                    className={cn('apx2rdns-chip', on && 'is-on')}
                    aria-pressed={on}
                    onClick={() => alternarAtributo(a)}
                  >
                    {RD_V2_ATTRIBUTE_LABELS[a] ?? a}
                  </button>
                )
              })}
            </div>
            <p className="apx2rdns-note">
              Só aparecem os atributos que esta família pode influenciar. A validação final é do
              servidor.
            </p>
          </div>
        )}

        <div className="apx2rdns-actions">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void pedirResumo()}
            disabled={busy || !familia || atributos.length === 0}
          >
            {busy ? 'Calculando…' : 'Ver resumo'}
          </Button>
        </div>

        {resumo && (
          <div className="apx2rdns-summary" role="region" aria-label="Resumo antes da contratação">
            <h4 className="apx2rdns-summary__title">Resumo antes da contratação</h4>
            <dl className="apx2rdns-summary__grid">
              <div>
                <dt>Investimento</dt>
                <dd>{formatUsd(resumo.cost)}</dd>
              </div>
              <div>
                <dt>Prazo</dt>
                <dd>{resumo.rounds} GP(s)</dd>
              </div>
              <div>
                <dt>Capacidade necessária</dt>
                <dd>
                  nível {resumo.facility_level_effective} · {resumo.facility_count} instalação(ões)
                </dd>
              </div>
              <div>
                <dt>Fator de qualidade</dt>
                <dd>{resumo.quality_factor}</dd>
              </div>
              <div>
                <dt>Caixa livre</dt>
                <dd>{formatUsd(resumo.cash_free)}</dd>
              </div>
              <div>
                <dt>Teto livre</dt>
                <dd>{formatUsd(resumo.cap_free)}</dd>
              </div>
            </dl>

            <div className="apx2rdns-probs">
              {Object.entries(resumo.distribution).map(([k, v]) => (
                <div key={k} className="apx2rdns-probs__row">
                  <span className="apx2rdns-probs__label">{k}</span>
                  <span className="apx2rdns-probs__bar">
                    <i style={{ width: `${Math.max(0, Math.min(100, v * 100))}%` }} />
                  </span>
                  <span className="apx2rdns-probs__val">{(v * 100).toFixed(1)}%</span>
                </div>
              ))}
            </div>

            <p className="apx2rdns-note">{resumo.note}</p>

            {!resumo.affordable && (
              <p className="apx2rdns-warn" role="alert">
                Caixa ou teto insuficiente para este tier. O servidor recusaria a contratação.
              </p>
            )}

            <div className="apx2rdns-actions">
              <Button
                size="sm"
                onClick={() => void contratar()}
                disabled={busy || !resumo.affordable}
              >
                {busy ? 'Contratando…' : 'Contratar projeto'}
              </Button>
            </div>
          </div>
        )}
      </section>

      <section className="apx2rdns-panel" aria-labelledby="rdns-ativos">
        <header className="apx2rdns-panel__head">
          <h3 id="rdns-ativos" className="apx2rdns-panel__title">
            Projetos em andamento ({ativos.length})
          </h3>
        </header>
        {ativos.length === 0 ? (
          <p className="apx2rdns-empty">Nenhum projeto de P&amp;D em andamento nesta carreira.</p>
        ) : (
          <ul className="apx2rdns-list">
            {ativos.map((p) => (
              <ProjectRow key={p.id} p={p} />
            ))}
          </ul>
        )}
      </section>

      <section className="apx2rdns-panel" aria-labelledby="rdns-hist">
        <header className="apx2rdns-panel__head">
          <h3 id="rdns-hist" className="apx2rdns-panel__title">
            Encerrados ({encerrados.length})
          </h3>
        </header>
        {encerrados.length === 0 ? (
          <p className="apx2rdns-empty">Nenhum projeto encerrado.</p>
        ) : (
          <ul className="apx2rdns-list">
            {encerrados.map((p) => (
              <ProjectRow key={p.id} p={p} />
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function ProjectRow({ p }: { p: RdV2Project }) {
  const [aberto, setAberto] = useState(false)
  const deltas =
    p.technical_result && typeof p.technical_result === 'object'
      ? ((p.technical_result as { deltas?: Record<string, number> }).deltas ?? null)
      : null

  return (
    <li className="apx2rdns-item">
      <div className="apx2rdns-item__head">
        <div className="apx2rdns-item__id">
          <strong>{p.name}</strong>
          <span className="apx2rdns-item__meta">
            {p.engine === 'v2' ? 'Motor V2' : 'Legado'}
            {p.tier ? ` · ${p.tier}` : ''}
            {p.risk_strategy ? ` · ${p.risk_strategy}` : ''}
          </span>
        </div>
        <EstadoSelo project={p} />
      </div>

      <dl className="apx2rdns-item__grid">
        <div>
          <dt>Componente-alvo</dt>
          <dd>{p.target_component || p.category || '—'}</dd>
        </div>
        <div>
          <dt>Progresso</dt>
          <dd>
            <progress value={p.progress_pct} max={100} aria-label="Progresso" />{' '}
            {p.progress_pct.toFixed(0)}%
          </dd>
        </div>
        <div>
          <dt>GPs restantes</dt>
          <dd>{p.rounds_remaining}</dd>
        </div>
        <div>
          <dt>Autorizado</dt>
          <dd>{formatUsd(p.cost)}</dd>
        </div>
        <div>
          <dt>Consumido</dt>
          <dd>{formatUsd(p.spent)}</dd>
        </div>
        <div>
          <dt>Reservado</dt>
          <dd>{formatUsd(p.reserved)}</dd>
        </div>
      </dl>

      {deltas && (
        <div className="apx2rdns-deltas">
          <span className="apx2rdns-deltas__title">Resultado tecnológico</span>
          <ul>
            {Object.entries(deltas).map(([k, v]) => (
              <li key={k} className={v >= 0 ? 'is-up' : 'is-down'}>
                {RD_V2_ATTRIBUTE_LABELS[k] ?? k}: {v > 0 ? '+' : ''}
                {v}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!p.can_cancel && p.cancel_blocked_reason && (
        <p className="apx2rdns-note apx2rdns-note--block">
          Cancelamento indisponível: {p.cancel_blocked_reason}
        </p>
      )}

      <button type="button" className="apx2rdns-toggle" onClick={() => setAberto((v) => !v)}>
        {aberto ? 'Ocultar detalhes' : 'Detalhes'}
      </button>
      {aberto && (
        <pre className="apx2rdns-json">{JSON.stringify(p.technical_result ?? p, null, 2)}</pre>
      )}
    </li>
  )
}
