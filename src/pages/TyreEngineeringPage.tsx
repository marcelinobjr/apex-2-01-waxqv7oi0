/**
 * APEX-PNEUS-01 / P4 — ENGENHARIA DE PNEUS (`/equipe/pneus`)
 *
 * Quatro abas na ordem aprovada:
 *   1. Pista e condições
 *   2. Jogos disponíveis
 *   3. Testes e análise
 *   4. Comparador de estratégias
 *
 * O que esta página NÃO faz: não consome pneus, não inicia treino, não avança
 * relógio e não grava plano ao abrir uma aba. Toda escrita exige o fluxo
 * canônico (P2/P3) e um clique explícito.
 *
 * Estados distintos: carregando, erro (com nova tentativa), sem carreira, sem
 * evento, sem estoque e vazio legítimo de teste/comparador. Erro nunca vira
 * lista vazia.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CircleDot,
  Gauge,
  Loader2,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react'
import {
  compoundImageUrl,
  conditionLabel,
  EMPTY_CONTEXT,
  lifeTone,
  loadTyrePageContext,
  remainingLifePct,
  wearPct,
  type TyrePageContext,
} from '@/services/tyrePageService'
import { wearPacePenaltyS } from '@/services/tyrePhysicsModel'
import { demandLabel } from '@/services/tyrePhysicsConfig'
import { TYRE_HEX, TYRE_LABEL, TYRE_SHORT, type TyreCompound } from '@/design-system/sportColors'
import type { PhysicalTyreSet } from '@/services/raceInteractiveModel'
import '@/design-system/tyre-engineering.css'

type AbaId = 'pista' | 'jogos' | 'testes' | 'comparador'

const ABAS: Array<{ id: AbaId; titulo: string; icone: typeof Gauge }> = [
  { id: 'pista', titulo: 'Pista e condições', icone: Gauge },
  { id: 'jogos', titulo: 'Jogos disponíveis', icone: CircleDot },
  { id: 'testes', titulo: 'Testes e análise', icone: BarChart3 },
  { id: 'comparador', titulo: 'Comparador de estratégias', icone: SlidersHorizontal },
]

const ORDEM_COMPOSTO: TyreCompound[] = ['SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET']

const USO_COMPOSTO: Record<TyreCompound, string> = {
  SOFT: 'Pista seca',
  MEDIUM: 'Pista seca',
  HARD: 'Pista seca',
  INTERMEDIATE: 'Pista úmida',
  WET: 'Muita água',
}

export default function TyreEngineeringPage() {
  const [aba, setAba] = useState<AbaId>('pista')
  const [carIndex, setCarIndex] = useState<1 | 2>(1)
  const [ctx, setCtx] = useState<TyrePageContext>(EMPTY_CONTEXT)
  const [carregando, setCarregando] = useState(true)
  const [selecionado, setSelecionado] = useState<string | null>(null)

  // Evento da URL: permite abrir a engenharia DENTRO de um fim de semana
  // específico (vindo da etapa Strategy do hub). Sem isso a página sempre
  // pegava o "próximo evento não concluído" e, com a corrida em andamento,
  // mostrava outro GP — nunca o que o jogador estava disputando.
  const [searchParams] = useSearchParams()
  const eventoDaUrl = searchParams.get('event') || searchParams.get('eventId') || undefined

  const carregar = useCallback(async () => {
    setCarregando(true)
    const next = await loadTyrePageContext({ carIndex, eventId: eventoDaUrl })
    setCtx(next)
    setCarregando(false)
  }, [carIndex, eventoDaUrl])

  useEffect(() => {
    void carregar()
  }, [carregar])

  // Trocar de carro invalida a seleção: nunca carregar objeto de outro carro.
  useEffect(() => {
    setSelecionado(null)
  }, [carIndex, ctx.eventId])

  const jogoSelecionado = useMemo(() => {
    if (!selecionado) return null
    return ctx.inventory.find((s) => s.id === selecionado) ?? null
  }, [selecionado, ctx.inventory])

  if (carregando && ctx.status === 'carregando') {
    return (
      <div className="apxtp-page">
        <div className="apxtp-stack" role="status" aria-live="polite" aria-busy="true">
          <div className="apxtp-skeleton" />
          <div className="apxtp-skeleton" />
          <p className="apxtp-sub">
            <Loader2 size={14} aria-hidden="true" className="inline-block animate-spin" />{' '}
            Carregando Engenharia de Pneus…
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="apxtp-page">
      <header className="apxtp-head">
        <p className="apxtp-eyebrow">
          <Link to="/equipe" className="apxtp-crumb">
            <ArrowLeft size={12} aria-hidden="true" /> Minha Equipe
          </Link>
          <span aria-hidden="true">/</span>
          <span>Engenharia de Pneus</span>
        </p>
        <h1 className="apxtp-title">Engenharia de Pneus</h1>
        <p className="apxtp-sub">
          {ctx.career ? (
            <>
              <strong>{ctx.seasonYear ?? '—'}</strong>
              {ctx.eventName ? (
                <>
                  {' · '}
                  {ctx.eventName}
                  {ctx.circuit ? ` · ${ctx.circuit.nome}` : ''}
                  {ctx.circuit
                    ? ` · ${ctx.circuit.voltas} voltas · ${ctx.circuit.extensaoKm} km`
                    : ''}
                </>
              ) : null}
            </>
          ) : (
            'Prepare os compostos para o próximo desafio.'
          )}
        </p>
      </header>

      {ctx.status === 'erro' ? (
        <div className="apxtp-note apxtp-note--error" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>
            <span className="apxtp-note-title">Não foi possível carregar</span>
            {ctx.motivo}
            <div style={{ marginTop: 'var(--ds-space-3)' }}>
              <button type="button" className="apxtp-btn" onClick={() => void carregar()}>
                <RefreshCw size={14} aria-hidden="true" /> Tentar de novo
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {ctx.status === 'sem-carreira' || ctx.status === 'sem-evento' ? (
        <div className="apxtp-empty">
          <h2 className="apxtp-empty-title">Selecione um fim de semana</h2>
          <p className="apxtp-sub">{ctx.motivo}</p>
          <p className="apxtp-sub">
            A Engenharia de Pneus trabalha sobre o fim de semana selecionado. Escolha o evento em{' '}
            <Link className="apxtp-link" to="/temporada">
              Temporada
            </Link>
            .
          </p>
        </div>
      ) : null}

      {ctx.status === 'ok' || ctx.status === 'sem-estoque' ? (
        <>
          <div className="apxtp-tabbar" role="tablist" aria-label="Seções da Engenharia de Pneus">
            {ABAS.map((t) => (
              <button
                key={t.id}
                role="tab"
                type="button"
                id={`tab-${t.id}`}
                aria-selected={aba === t.id}
                aria-controls={`painel-${t.id}`}
                tabIndex={aba === t.id ? 0 : -1}
                className="apxtp-tab"
                onClick={() => setAba(t.id)}
              >
                <t.icone size={15} aria-hidden="true" /> {t.titulo}
              </button>
            ))}
            {ctx.cockpit.length > 1 ? (
              <div className="apxtp-carswitch" role="group" aria-label="Carro selecionado">
                {ctx.cockpit.map((c) => (
                  <button
                    key={c.driverId}
                    type="button"
                    aria-pressed={carIndex === c.carIndex}
                    className="apxtp-chip"
                    onClick={() => setCarIndex(c.carIndex)}
                  >
                    Carro {c.carIndex} · {c.driverName}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {aba === 'pista' ? <AbaPista ctx={ctx} onIrPara={setAba} /> : null}
          {aba === 'jogos' ? (
            <AbaJogos
              ctx={ctx}
              selecionado={selecionado}
              onSelecionar={setSelecionado}
              jogoSelecionado={jogoSelecionado}
              onIrPara={setAba}
            />
          ) : null}
          {aba === 'testes' ? <AbaTestes ctx={ctx} onIrPara={setAba} /> : null}
          {aba === 'comparador' ? <AbaComparador ctx={ctx} onIrPara={setAba} /> : null}
        </>
      ) : null}
    </div>
  )
}

/* ============================================================== aba 1 */

function AbaPista({ ctx, onIrPara }: { ctx: TyrePageContext; onIrPara: (a: AbaId) => void }) {
  const c = ctx.circuit
  const p = ctx.profile
  const contagem = useMemo(() => contarPorComposto(ctx.inventory), [ctx.inventory])
  const totalJogos = ctx.inventory.length
  const disponiveis = ctx.inventory.filter((s) => s.isAvailable).length
  const foto = ctx.circuitPhoto

  return (
    <div
      className="apxtp-stack"
      id="painel-pista"
      role="tabpanel"
      aria-labelledby="tab-pista"
      style={{ gap: 'var(--ds-space-6)' }}
    >
      <div className="apxtp-stats">
        <Stat label="Próximo GP" value={ctx.eventName ?? '—'} hint={c?.pais ?? ''} small />
        <Stat label="Traçado" value={c?.tipo ?? '—'} hint={c?.cidade ?? ''} small />
        <Stat
          label="Distância"
          value={c ? `${Math.round(c.extensaoKm * c.voltas)} km` : '—'}
          hint={c ? `${c.voltas} voltas · ${c.extensaoKm} km` : ''}
        />
        <Stat label="Perda no pit stop" value={c ? `${c.perdaPitStopS.toFixed(1)} s` : '—'} />
        <Stat
          label="Jogos no estoque"
          value={String(totalJogos)}
          hint={`${disponiveis} disponíveis`}
          tone="primary"
        />
      </div>

      <div className="apxtp-grid-2">
        <section className="apxtp-card" aria-labelledby="pista-perfil">
          <div className="apxtp-card-head">
            <div>
              <p className="apxtp-card-eyebrow">
                {c?.pais ?? ''}
                {c?.cidade ? ` · ${c.cidade}` : ''}
              </p>
              <h2 className="apxtp-card-title" id="pista-perfil">
                {c?.nome ?? 'Circuito'}
              </h2>
            </div>
            <span className="apxtp-tag apxtp-tag--muted">Etapa {ctx.eventRound ?? '—'}</span>
          </div>

          {foto ? (
            <img
              className="apxtp-circuit-img"
              src={foto}
              alt={`Vista do circuito ${c?.nome ?? ''}`}
              loading="lazy"
            />
          ) : null}

          {p ? (
            <div className="apxtp-stack" style={{ gap: 'var(--ds-space-3)' }}>
              <div className="apxtp-card-head">
                <p className="apxtp-card-eyebrow">Perfil de exigência</p>
                <span
                  className={
                    p.source === 'fallback'
                      ? 'apxtp-tag apxtp-tag--warn'
                      : 'apxtp-tag apxtp-tag--muted'
                  }
                >
                  {p.source === 'fallback' ? 'Estimativa neutra' : 'Calibração do jogo'}
                </span>
              </div>
              <Demanda label="Abrasividade" valor={p.abrasiveness} />
              <Demanda label="Carga lateral" valor={p.lateralDemand} />
              <Demanda label="Frenagem / tração" valor={p.brakingTractionDemand} />
              {p.note ? <p className="apxtp-sub">{p.note}</p> : null}
            </div>
          ) : null}

          {ctx.circuitHistory ? (
            <details className="apxtp-details">
              <summary>História do circuito</summary>
              <p className="apxtp-sub">{ctx.circuitHistory}</p>
            </details>
          ) : null}
        </section>

        <div className="apxtp-stack">
          <section className="apxtp-card apxtp-card--raised" aria-labelledby="pista-eng">
            <p className="apxtp-card-eyebrow">Leitura do engenheiro</p>
            <h2 className="apxtp-card-title" id="pista-eng">
              Estimativa inicial
            </h2>
            <ul className="apxtp-bullets">
              <li>Teste os compostos antes de definir as paradas.</li>
              {p && p.lateralDemand >= 0.65 ? (
                <li>Curvas de alta carga exigem estabilidade térmica do composto.</li>
              ) : null}
              {p && p.brakingTractionDemand >= 0.65 ? (
                <li>Frenagem forte castiga o eixo dianteiro e a tração na saída.</li>
              ) : null}
              {p && p.abrasiveness >= 0.55 ? (
                <li>Asfalto agressivo: a janela útil encolhe rápido no fim do stint.</li>
              ) : null}
              <li>A pista pode mudar durante o fim de semana.</li>
            </ul>
            <p className="apxtp-sub">
              <strong>Próximo passo:</strong> use o Treino Livre para refinar a análise.
            </p>
            <div className="apxtp-row">
              <Link className="apxtp-btn apxtp-btn--primary" to="/temporada">
                Abrir Treino Livre
              </Link>
              <button type="button" className="apxtp-btn" onClick={() => onIrPara('jogos')}>
                Ver jogos disponíveis <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
          </section>

          <section className="apxtp-card" aria-labelledby="pista-compostos">
            <div className="apxtp-card-head">
              <h2 className="apxtp-card-title" id="pista-compostos">
                Compostos e aplicação
              </h2>
            </div>
            <p className="apxtp-sub">
              Escolha conforme a pista, a duração do stint e o ritmo observado.
            </p>
            <div className="apxtp-compounds">
              {ORDEM_COMPOSTO.map((comp) => (
                <div className="apxtp-compound" key={comp}>
                  <img
                    className="apxtp-compound-img"
                    src={compoundImageUrl(comp)}
                    alt={`Pneu ${TYRE_LABEL[comp]}`}
                    loading="lazy"
                    width={72}
                    height={72}
                  />
                  <span className="apxtp-compound-name">
                    <span
                      className="apxtp-compound-badge apxtp-compound-badge--sm"
                      style={{ background: TYRE_HEX[comp] }}
                      aria-hidden="true"
                    >
                      {TYRE_SHORT[comp]}
                    </span>
                    {TYRE_LABEL[comp]}
                  </span>
                  <span className="apxtp-compound-use">{USO_COMPOSTO[comp]}</span>
                  <span className="apxtp-compound-use">
                    {contagem[comp] ? `${contagem[comp]} no estoque` : 'Sem jogo'}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {ctx.status === 'sem-estoque' ? (
        <div className="apxtp-note apxtp-note--info">
          <CircleDot size={16} aria-hidden="true" />
          <div>
            <span className="apxtp-note-title">Sem estoque para este fim de semana</span>
            {ctx.motivo}
          </div>
        </div>
      ) : null}
    </div>
  )
}

/* ============================================================== aba 2 */

function AbaJogos({
  ctx,
  selecionado,
  onSelecionar,
  jogoSelecionado,
  onIrPara,
}: {
  ctx: TyrePageContext
  selecionado: string | null
  onSelecionar: (id: string | null) => void
  jogoSelecionado: PhysicalTyreSet | null
  onIrPara: (a: AbaId) => void
}) {
  const [filtro, setFiltro] = useState<'todos' | 'disponiveis' | 'novos' | 'usados'>('todos')
  const [busca, setBusca] = useState('')

  const todos = ctx.inventory
  const contagem = useMemo(() => contarPorComposto(todos), [todos])

  // Contagens ANTES do filtro e da paginação (exigência U04).
  const resumo = useMemo(() => {
    let disponiveis = 0
    let novos = 0
    let usados = 0
    let montado = 0
    for (const s of todos) {
      if (s.isAvailable) disponiveis += 1
      if (remainingLifePct(s) >= 95) novos += 1
      else usados += 1
      if (!s.isAvailable) montado += 1
    }
    return { total: todos.length, disponiveis, novos, usados, montado }
  }, [todos])

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return todos.filter((s) => {
      const vida = remainingLifePct(s)
      if (filtro === 'disponiveis' && !s.isAvailable) return false
      if (filtro === 'novos' && vida < 95) return false
      if (filtro === 'usados' && vida >= 95) return false
      if (!termo) return true
      return (
        s.id.toLowerCase().includes(termo) || TYRE_LABEL[s.compound].toLowerCase().includes(termo)
      )
    })
  }, [todos, filtro, busca])

  if (todos.length === 0) {
    return (
      <div className="apxtp-empty" id="painel-jogos" role="tabpanel" aria-labelledby="tab-jogos">
        <h2 className="apxtp-empty-title">Sem estoque para este fim de semana</h2>
        <p className="apxtp-sub">{ctx.motivo}</p>
      </div>
    )
  }

  return (
    <div
      id="painel-jogos"
      role="tabpanel"
      aria-labelledby="tab-jogos"
      className="apxtp-stack"
      style={{ gap: 'var(--ds-space-6)' }}
    >
      <div className="apxtp-stats">
        <Stat label="Jogos no inventário" value={String(resumo.total)} />
        <Stat
          label="Disponíveis"
          value={String(resumo.disponiveis)}
          hint={resumo.montado ? `${resumo.montado} montado` : ''}
          tone="primary"
        />
        <Stat label="Jogos novos" value={String(resumo.novos)} />
        <Stat label="Jogos usados" value={String(resumo.usados)} />
      </div>

      <div className="apxtp-compounds apxtp-compounds--strip">
        {ORDEM_COMPOSTO.map((comp) => (
          <div className="apxtp-compound apxtp-compound--strip" key={comp}>
            <img
              className="apxtp-compound-img apxtp-compound-img--sm"
              src={compoundImageUrl(comp)}
              alt={`Pneu ${TYRE_LABEL[comp]}`}
              loading="lazy"
              width={40}
              height={40}
            />
            <span className="apxtp-compound-name apxtp-compound-name--sm">
              <span
                className="apxtp-compound-badge apxtp-compound-badge--xs"
                style={{ background: TYRE_HEX[comp] }}
                aria-hidden="true"
              >
                {TYRE_SHORT[comp]}
              </span>
              {TYRE_LABEL[comp]}
            </span>
            <span className="apxtp-num apxtp-compound-count">{contagem[comp] ?? 0}</span>
          </div>
        ))}
      </div>

      <div className="apxtp-grid-2">
        <section className="apxtp-card" aria-labelledby="jogos-lista">
          <div className="apxtp-card-head">
            <div>
              <p className="apxtp-card-eyebrow">Carro {ctx.carIndex}</p>
              <h2 className="apxtp-card-title" id="jogos-lista">
                Jogos no inventário
              </h2>
            </div>
            <label className="apxtp-search">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar jogo"
                aria-label="Buscar jogo por identificação"
              />
            </label>
          </div>

          <div className="apxtp-filters" role="group" aria-label="Filtro de jogos">
            {(
              [
                ['todos', 'Todos'],
                ['disponiveis', 'Disponíveis'],
                ['novos', 'Novos'],
                ['usados', 'Usados'],
              ] as const
            ).map(([id, rotulo]) => (
              <button
                key={id}
                type="button"
                className="apxtp-filter"
                aria-pressed={filtro === id}
                onClick={() => setFiltro(id)}
              >
                {rotulo}
              </button>
            ))}
            <span className="apxtp-sub apxtp-filter-count" role="status">
              {filtrados.length} de {todos.length}
            </span>
          </div>

          <div className="apxtp-tablewrap">
            <table className="apxtp-table">
              <caption className="apxtp-sr-only">
                Inventário físico do carro {ctx.carIndex}. Selecione uma linha para ver o detalhe.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Jogo</th>
                  <th scope="col">Composto</th>
                  <th scope="col">Vida restante</th>
                  <th scope="col">Voltas</th>
                  <th scope="col">Estado</th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map((s) => {
                  const vida = remainingLifePct(s)
                  const tone = lifeTone(s)
                  const isSel = selecionado === s.id
                  return (
                    <tr key={s.id} data-selected={isSel}>
                      <td colSpan={5} className="apxtp-cell-btn">
                        <button
                          type="button"
                          className="apxtp-rowbtn"
                          aria-pressed={isSel}
                          aria-label={`Selecionar jogo ${s.id}, ${TYRE_LABEL[s.compound]}, ${vida.toFixed(0)} por cento de vida`}
                          onClick={() => onSelecionar(isSel ? null : s.id)}
                        >
                          <img
                            className="apxtp-tyre-img"
                            src={compoundImageUrl(s.compound)}
                            alt=""
                            aria-hidden="true"
                            loading="lazy"
                            width={44}
                            height={44}
                          />
                          {/* Regra do dono (25/12/2026): o código técnico do jogo
                              (`tyre_pil_0069_SOFT_1`) NÃO aparece. Mostra a
                              identificação do conjunto no padrão da prancha: S-01. */}
                          <span className="apxtp-num apxtp-row-id">
                            {TYRE_SHORT[s.compound]}-
                            {String(s.setNumber ?? s.id.replace(/\D/g, '').slice(-2)).padStart(
                              2,
                              '0',
                            )}
                          </span>
                          <span className="apxtp-row apxtp-comp-cell">
                            <span
                              className="apxtp-compound-badge apxtp-compound-badge--xs"
                              style={{ background: TYRE_HEX[s.compound] }}
                              aria-hidden="true"
                            >
                              {TYRE_SHORT[s.compound]}
                            </span>
                            {TYRE_LABEL[s.compound]}
                          </span>
                          <span className="apxtp-life">
                            <span className="apxtp-life-track">
                              <span
                                className={`apxtp-life-fill apxtp-life-fill--${tone}`}
                                style={{ width: `${vida}%` }}
                              />
                            </span>
                            <span className="apxtp-num">{vida.toFixed(0)}%</span>
                          </span>
                          <span className="apxtp-row apxtp-state-cell">
                            <span className="apxtp-num">{s.lapsUsed}</span>
                            <span
                              className={
                                s.isAvailable
                                  ? 'apxtp-tag apxtp-tag--ok'
                                  : 'apxtp-tag apxtp-tag--muted'
                              }
                            >
                              {s.isAvailable ? 'Disponível' : 'Montado'}
                            </span>
                          </span>
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {filtrados.length === 0 ? (
            <p className="apxtp-sub">Nenhum jogo atende a este filtro.</p>
          ) : null}
        </section>

        <aside className="apxtp-stack" aria-labelledby="jogo-detalhe">
          <section className="apxtp-card apxtp-card--raised">
            <p className="apxtp-card-eyebrow">Jogo selecionado</p>
            <h2 className="apxtp-card-title" id="jogo-detalhe">
              {jogoSelecionado
                ? `${TYRE_SHORT[jogoSelecionado.compound]}-${String(
                    jogoSelecionado.setNumber ?? jogoSelecionado.id.replace(/\D/g, '').slice(-2),
                  ).padStart(2, '0')}`
                : 'Nenhum'}
            </h2>
            {jogoSelecionado ? (
              <DetalheJogo jogo={jogoSelecionado} carIndex={ctx.carIndex} onIrPara={onIrPara} />
            ) : (
              <p className="apxtp-sub">
                Selecione um jogo na lista para ver o detalhe. Selecionar é só consulta: não monta,
                não reserva e não consome estoque.
              </p>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}

function DetalheJogo({
  jogo,
  carIndex,
  onIrPara,
}: {
  jogo: PhysicalTyreSet
  carIndex: 1 | 2
  onIrPara: (a: AbaId) => void
}) {
  const vida = remainingLifePct(jogo)
  const desgaste = wearPct(jogo)
  const pena = wearPacePenaltyS(desgaste)
  return (
    <div className="apxtp-stack">
      <div className="apxtp-detail-hero">
        <img
          className="apxtp-tyre-img apxtp-tyre-img--lg"
          src={compoundImageUrl(jogo.compound)}
          alt={`Pneu ${TYRE_LABEL[jogo.compound]}`}
          width={132}
          height={132}
        />
        <div className="apxtp-stack" style={{ gap: 'var(--ds-space-2)' }}>
          <div className="apxtp-row" style={{ gap: 8 }}>
            <span
              className="apxtp-compound-badge apxtp-compound-badge--sm"
              style={{ background: TYRE_HEX[jogo.compound] }}
              aria-hidden="true"
            >
              {TYRE_SHORT[jogo.compound]}
            </span>
            <strong>{TYRE_LABEL[jogo.compound]}</strong>
          </div>
          <span className="apxtp-tag apxtp-tag--ok">{conditionLabel(jogo)}</span>
        </div>
      </div>

      <div>
        <p className="apxtp-card-eyebrow">Vida restante</p>
        <div className="apxtp-life apxtp-life--lg">
          <span className="apxtp-life-track">
            <span
              className={`apxtp-life-fill apxtp-life-fill--${lifeTone(jogo)}`}
              style={{ width: `${vida}%` }}
            />
          </span>
          <span className="apxtp-num apxtp-life-num">{vida.toFixed(0)}%</span>
        </div>
      </div>

      <dl className="apxtp-kv">
        <dt>Desgaste</dt>
        <dd>{desgaste.toFixed(0)}%</dd>
        <dt>Voltas utilizadas</dt>
        <dd>{jogo.lapsUsed}</dd>
        <dt>Condição</dt>
        <dd>{conditionLabel(jogo)}</dd>
        <dt>Alocação</dt>
        <dd>Carro {carIndex}</dd>
        <dt>Penalidade por desgaste</dt>
        <dd>{pena.toFixed(2)} s</dd>
      </dl>

      <div className="apxtp-row">
        <button
          type="button"
          className="apxtp-btn"
          onClick={() => onIrPara('comparador')}
          title="Abre o comparador e não monta o jogo"
        >
          Usar no planejamento
        </button>
        <button type="button" className="apxtp-btn" onClick={() => onIrPara('testes')}>
          Ver análise do stint <ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>

      <p className="apxtp-sub">
        Penalidade calculada pelo núcleo físico do jogo. Estado térmico e dano permanente deste jogo
        ainda não são persistidos — quando forem, aparecem aqui identificados como estimativa do
        modelo, nunca como medida de sensor.
      </p>
    </div>
  )
}

/* ============================================================== aba 3 */

function AbaTestes({ ctx, onIrPara }: { ctx: TyrePageContext; onIrPara: (a: AbaId) => void }) {
  const contagem = useMemo(() => contarPorComposto(ctx.inventory), [ctx.inventory])
  const carro = ctx.cockpit.find((c) => c.carIndex === ctx.carIndex)
  // O que o TREINO realmente mediu (estilo do dono, 25/12): a aba lia zero fixo.
  const carIndex = ctx.carIndex
  const medido = ctx.practice.medido[carIndex] || {}
  const voltas = ctx.practice.voltas[carIndex] || 0
  const stints = ctx.practice.stints[carIndex] || 0
  const sessoes = ctx.practice.sessoes[carIndex] || []
  const cobertos = ORDEM_COMPOSTO.filter((c) => medido[c]).length
  const temTreino = voltas > 0

  return (
    <div
      id="painel-testes"
      role="tabpanel"
      aria-labelledby="tab-testes"
      className="apxtp-stack"
      style={{ gap: 'var(--ds-space-6)' }}
    >
      <div className="apxtp-stats">
        <Stat
          label="Sessões com dado"
          value={sessoes.length > 0 ? sessoes.join(' · ') : '—'}
          hint={carro ? `Carro ${carro.carIndex} · ${carro.driverName}` : ''}
          small
        />
        <Stat
          label="Stints registrados"
          value={String(stints)}
          hint={stints === 0 ? 'Nenhum stint deste carro' : 'Treino Livre'}
        />
        <Stat
          label="Voltas medidas"
          value={String(voltas)}
          hint={voltas === 0 ? 'Sem volta válida' : 'Voltas cronometradas'}
        />
        <Stat
          label="Cobertura"
          value={`${cobertos} de ${ORDEM_COMPOSTO.length}`}
          hint="Compostos com volta medida"
        />
      </div>

      <div className="apxtp-grid-2">
        <section className="apxtp-card" aria-labelledby="teste-prep">
          <h2 className="apxtp-card-title" id="teste-prep">
            Preparar novo teste
          </h2>
          <p className="apxtp-sub">
            O teste usa um jogo do inventário e é executado pelo fluxo do Treino Livre — abrir esta
            aba nunca dispara treino, consumo ou avanço de relógio.
          </p>

          <div className="apxtp-note apxtp-note--info">
            <AlertTriangle size={16} aria-hidden="true" />
            <div>
              <span className="apxtp-note-title">
                {temTreino ? 'Treino conectado' : 'Ainda sem stint neste fim de semana'}
              </span>
              {temTreino
                ? `Este carro tem ${voltas} voltas medidas em ${sessoes.join(', ')}. A comparação de estratégias usa exatamente esses tempos.`
                : 'Rode um stint no Treino Livre para a cobertura e a comparação de estratégias passarem a usar tempo real.'}
            </div>
          </div>

          <div className="apxtp-row">
            <Link className="apxtp-btn apxtp-btn--primary" to="/temporada">
              Abrir Treino Livre
            </Link>
            <button type="button" className="apxtp-btn" onClick={() => onIrPara('comparador')}>
              Comparar estratégias
            </button>
          </div>
        </section>

        <section className="apxtp-card" aria-labelledby="teste-cobertura">
          <h2 className="apxtp-card-title" id="teste-cobertura">
            Cobertura dos testes
          </h2>
          <div className="apxtp-stack" style={{ gap: 'var(--ds-space-2)' }}>
            {ORDEM_COMPOSTO.map((comp) => (
              <div className="apxtp-row apxtp-coverage" key={comp}>
                <span className="apxtp-row" style={{ gap: 8 }}>
                  <img
                    className="apxtp-compound-img apxtp-compound-img--xs"
                    src={compoundImageUrl(comp)}
                    alt=""
                    aria-hidden="true"
                    loading="lazy"
                    width={28}
                    height={28}
                  />
                  <span
                    className="apxtp-compound-badge apxtp-compound-badge--xs"
                    style={{ background: TYRE_HEX[comp] }}
                    aria-hidden="true"
                  >
                    {TYRE_SHORT[comp]}
                  </span>
                  {TYRE_LABEL[comp]}
                </span>
                {medido[comp] ? (
                  <span className="apxtp-tag apxtp-tag--ok">
                    {medido[comp].laps} voltas · {Math.floor(medido[comp].bestLapS / 60)}:
                    {String(Math.floor(medido[comp].bestLapS % 60)).padStart(2, '0')}.
                    {String(Math.round((medido[comp].bestLapS % 1) * 1000)).padStart(3, '0')}
                  </span>
                ) : (
                  <span className="apxtp-tag apxtp-tag--muted">Sem teste</span>
                )}
              </div>
            ))}
          </div>
          <p className="apxtp-sub">
            {temTreino
              ? `Medido nos Treinos Livres: ${sessoes.join(', ')}. Composto sem volta registrada aparece como "Sem teste" — nunca com tempo estimado.`
              : 'Nenhum stint deste carro registrado nos Treinos Livres deste fim de semana.'}{' '}
            Estoque: {contagem.SOFT ?? 0} macio(s), {contagem.MEDIUM ?? 0} médio(s),{' '}
            {contagem.HARD ?? 0} duro(s).
          </p>
        </section>
      </div>
    </div>
  )
}

/* ============================================================== aba 4 */

function AbaComparador({ ctx, onIrPara }: { ctx: TyrePageContext; onIrPara: (a: AbaId) => void }) {
  // Comparador REAL (25/12/2026): antes esta aba era um placeholder ("entra no
  // P3") e dizia "sem dados" mesmo com os três TL concluídos. Agora ele usa as
  // voltas MEDIDAS no treino deste carro + a perda de pit-stop do circuito, que
  // são os mesmos insumos do painel da etapa Strategy. Estratégia com composto
  // sem medição NÃO recebe número — mostra o motivo.
  const carIndex = ctx.carIndex
  const medido = ctx.practice.medido[carIndex] || {}
  const voltasMedidas = ctx.practice.voltas[carIndex] || 0
  const totalLaps = ctx.circuit?.voltas || 0
  const pitLossS = typeof ctx.circuit?.perdaPitStopS === 'number' ? ctx.circuit.perdaPitStopS : null

  const lapSecondsByCompound: Partial<Record<TyreCompound, number>> = {}
  for (const [comp, m] of Object.entries(medido)) {
    if (m) lapSecondsByCompound[comp as TyreCompound] = m.bestLapS
  }

  // Planos clássicos de 1, 2 e 3 paradas, distribuídos na prova.
  const planos: Array<{
    nome: string
    paradas: number
    stints: Array<{ compound: TyreCompound; inicio: number; fim: number; laps: number }>
  }> = []
  if (totalLaps > 0) {
    const construir = (nome: string, fracs: number[], compostos: TyreCompound[]) => {
      const paradas = fracs.map((f) =>
        Math.max(2, Math.min(totalLaps - 1, Math.round(totalLaps * f))),
      )
      const stints: Array<{ compound: TyreCompound; inicio: number; fim: number; laps: number }> =
        []
      stints.push({
        compound: compostos[0],
        inicio: 1,
        fim: paradas[0] ?? totalLaps,
        laps: Math.max(1, (paradas[0] ?? totalLaps) - 1),
      })
      for (let i = 0; i < paradas.length; i++) {
        const inicio = paradas[i]
        const fim = i < paradas.length - 1 ? paradas[i + 1] : totalLaps
        stints.push({
          compound: compostos[i + 1] || 'MEDIUM',
          inicio,
          fim,
          laps: Math.max(1, fim - inicio),
        })
      }
      planos.push({ nome, paradas: paradas.length, stints })
    }
    construir('Plano A · 3 paradas', [0.24, 0.5, 0.74], ['SOFT', 'SOFT', 'MEDIUM', 'MEDIUM'])
    construir('Plano B · 2 paradas', [0.35, 0.68], ['MEDIUM', 'HARD', 'MEDIUM'])
    construir('Plano C · 1 parada', [0.5], ['MEDIUM', 'HARD'])
  }

  const calcular = (stints: Array<{ compound: TyreCompound; laps: number }>, idx: number) => {
    let total = 0
    for (const s of stints) {
      const perLap = lapSecondsByCompound[s.compound]
      if (typeof perLap !== 'number')
        return {
          total: null as number | null,
          motivo: `Sem volta medida para ${TYRE_LABEL[s.compound]}`,
        }
      total += perLap * s.laps
      if (s !== stints[0]) total += pitLossS ?? 0
    }
    void idx
    return { total, motivo: null as string | null }
  }

  return (
    <div
      id="painel-comparador"
      role="tabpanel"
      aria-labelledby="tab-comparador"
      className="apxtp-stack"
      style={{ gap: 'var(--ds-space-6)' }}
    >
      <div className="apxtp-stats">
        <Stat
          label="Distância da prova"
          value={ctx.circuit ? String(ctx.circuit.voltas) : '—'}
          hint="voltas"
        />
        <Stat
          label="Perda no box"
          value={ctx.circuit ? `${ctx.circuit.perdaPitStopS.toFixed(0)} s` : '—'}
        />
        <Stat label="Cenário" value="Pista seca" />
        <Stat
          label="Base da previsão"
          value={voltasMedidas > 0 ? `${voltasMedidas} voltas` : 'Sem dados'}
          hint={voltasMedidas > 0 ? 'Medido no treino' : 'Nenhum stint registrado'}
          small
        />
      </div>

      {voltasMedidas === 0 ? (
        <div className="apxtp-note apxtp-note--warn">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>
            <span className="apxtp-note-title">Sem medição de treino</span>
            A comparação usa as voltas registradas no Treino Livre. Sem stint deste carro não há
            tempo total a comparar — e esta aba não inventa número.
          </div>
        </div>
      ) : null}

      <div className="apxtp-grid-3">
        {planos.map((plano) => {
          const r = calcular(plano.stints, 0)
          return (
            <section className="apxtp-plan" key={plano.nome} aria-label={plano.nome}>
              <div className="apxtp-plan-head">
                <span className="apxtp-plan-name">{plano.nome}</span>
                <span className="apxtp-tag apxtp-tag--muted">
                  {plano.paradas} {plano.paradas === 1 ? 'parada' : 'paradas'}
                </span>
              </div>
              <div className="apxtp-stack" style={{ gap: 4 }}>
                {plano.stints.map((s, i) => (
                  <span className="apxtp-row" key={`${plano.nome}-${i}`} style={{ gap: 6 }}>
                    <span
                      className="apxtp-compound-badge apxtp-compound-badge--xs"
                      style={{ background: TYRE_HEX[s.compound] }}
                      aria-hidden="true"
                    >
                      {TYRE_SHORT[s.compound]}
                    </span>
                    <span className="apxtp-sub" style={{ margin: 0 }}>
                      V{s.inicio}→V{s.fim} · {s.laps} voltas
                    </span>
                  </span>
                ))}
              </div>
              <div className="apxtp-plan-total" aria-label="Tempo total estimado">
                {r.total != null
                  ? `${Math.floor(r.total / 3600) > 0 ? `${Math.floor(r.total / 3600)}:` : ''}${String(Math.floor((r.total % 3600) / 60)).padStart(2, '0')}:${String(Math.round(r.total % 60)).padStart(2, '0')}`
                  : '—'}
              </div>
              {r.motivo ? <p className="apxtp-sub">{r.motivo}</p> : null}
            </section>
          )
        })}
      </div>

      <div className="apxtp-row">
        <button type="button" className="apxtp-btn" onClick={() => onIrPara('testes')}>
          Voltar aos testes
        </button>
      </div>
    </div>
  )
}

/* ============================================================ auxiliares */

function Stat({
  label,
  value,
  hint,
  tone,
  small,
}: {
  label: string
  value: string
  hint?: string
  tone?: 'primary'
  small?: boolean
}) {
  return (
    <div className="apxtp-stat">
      <span className="apxtp-stat-label">{label}</span>
      <span
        className={
          tone === 'primary' ? 'apxtp-stat-value apxtp-stat-value--primary' : 'apxtp-stat-value'
        }
        style={small ? { fontSize: 'var(--ds-text-lg)' } : undefined}
      >
        {value}
      </span>
      {hint ? <span className="apxtp-stat-hint">{hint}</span> : null}
    </div>
  )
}

function Demanda({ label, valor }: { label: string; valor: number }) {
  const pct = Math.round(Math.max(0, Math.min(1, valor)) * 100)
  return (
    <div className="apxtp-demand">
      <span className="apxtp-demand-label">{label}</span>
      <span
        className="apxtp-demand-track"
        role="meter"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${label}: ${demandLabel(valor)}`}
      >
        <span className="apxtp-demand-fill" style={{ width: `${pct}%` }} />
      </span>
      <span className="apxtp-demand-value">{demandLabel(valor)}</span>
    </div>
  )
}

function contarPorComposto(inventory: PhysicalTyreSet[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const comp of ORDEM_COMPOSTO) out[comp] = 0
  for (const s of inventory) out[s.compound] = (out[s.compound] ?? 0) + 1
  return out
}
