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
import { Link } from 'react-router-dom'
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

  const carregar = useCallback(async () => {
    setCarregando(true)
    const next = await loadTyrePageContext({ carIndex })
    setCtx(next)
    setCarregando(false)
  }, [carIndex])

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
          <Link to="/equipe">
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

  return (
    <div
      className="apxtp-stack"
      id="painel-pista"
      role="tabpanel"
      aria-labelledby="tab-pista"
      style={{ gap: 'var(--ds-space-6)' }}
    >
      <div className="apxtp-stats">
        <Stat label="Próximo GP" value={ctx.eventName ?? '—'} hint={c?.cidade ?? ''} small />
        <Stat
          label="Condição"
          value={c ? 'Pista seca' : '—'}
          hint={c ? `${c.voltas} voltas · ${c.extensaoKm} km` : ''}
          small
        />
        <Stat
          label="Distância de prova"
          value={c ? `${Math.round(c.extensaoKm * c.voltas)} km` : '—'}
        />
        <Stat label="Perda no box" value={c ? `${c.perdaPitStopS.toFixed(0)} s` : '—'} />
        <Stat label="Treino" value="Aguardando teste" hint="Refine a previsão na pista" small />
      </div>

      <div className="apxtp-grid-2">
        <section className="apxtp-card" aria-labelledby="pista-perfil">
          <div className="apxtp-card-head">
            <h2 className="apxtp-card-title" id="pista-perfil">
              {c?.nome ?? 'Circuito'}
            </h2>
            <span className="apxtp-tag apxtp-tag--muted">{c?.pais ?? ''}</span>
          </div>

          {c ? (
            <dl className="apxtp-kv">
              <dt>Cidade</dt>
              <dd>{c.cidade}</dd>
              <dt>Extensão</dt>
              <dd>{c.extensaoKm} km</dd>
              <dt>Voltas</dt>
              <dd>{c.voltas}</dd>
              <dt>Traçado</dt>
              <dd>{c.tipo}</dd>
              <dt>Sentido</dt>
              <dd>{c.sentidoCorrida}</dd>
              <dt>Altitude</dt>
              <dd>{c.altitudeM} m</dd>
            </dl>
          ) : (
            <p className="apxtp-sub">Evento sem circuito associado.</p>
          )}

          {p ? (
            <div className="apxtp-stack" style={{ gap: 'var(--ds-space-3)' }}>
              <p className="apxtp-card-eyebrow">
                Perfil de exigência{' '}
                {p.source === 'fallback' ? '(estimativa neutra)' : '(calibração do jogo)'}
              </p>
              <Demanda label="Abrasividade" valor={p.abrasiveness} />
              <Demanda label="Carga lateral" valor={p.lateralDemand} />
              <Demanda label="Frenagem / tração" valor={p.brakingTractionDemand} />
              {p.note ? <p className="apxtp-sub">{p.note}</p> : null}
              <p className="apxtp-sub">
                Analise o desgaste junto com o ritmo e as condições da pista.
              </p>
            </div>
          ) : null}
        </section>

        <div className="apxtp-stack">
          <section className="apxtp-card apxtp-card--raised" aria-labelledby="pista-eng">
            <p className="apxtp-card-eyebrow">Leitura do engenheiro</p>
            <h2 className="apxtp-card-title" id="pista-eng">
              Estimativa inicial
            </h2>
            <ul
              className="apxtp-stack"
              style={{ gap: 'var(--ds-space-2)', paddingLeft: 18, margin: 0 }}
            >
              <li className="apxtp-sub">Teste os compostos antes de definir as paradas.</li>
              {p && p.lateralDemand >= 0.65 ? (
                <li className="apxtp-sub">Curvas rápidas exigem estabilidade térmica.</li>
              ) : null}
              {p && p.brakingTractionDemand >= 0.65 ? (
                <li className="apxtp-sub">Frenagem forte castiga o eixo dianteiro.</li>
              ) : null}
              <li className="apxtp-sub">A pista pode mudar durante o fim de semana.</li>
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
                  <span
                    className="apxtp-compound-badge"
                    style={{ background: TYRE_HEX[comp] }}
                    aria-hidden="true"
                  >
                    {TYRE_SHORT[comp]}
                  </span>
                  <span className="apxtp-compound-name">{TYRE_LABEL[comp]}</span>
                  <span className="apxtp-compound-use">{USO_COMPOSTO[comp]}</span>
                  <span className="apxtp-compound-use">
                    {contagem[comp] ? `${contagem[comp]} jogo(s)` : '—'}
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
          hint={resumo.montado ? `${resumo.montado} jogo montado` : ''}
          tone="primary"
        />
        <Stat label="Jogos novos" value={String(resumo.novos)} />
        <Stat label="Jogos usados" value={String(resumo.usados)} />
      </div>

      <div className="apxtp-card" style={{ gap: 'var(--ds-space-4)' }}>
        <div className="apxtp-row" style={{ gap: 'var(--ds-space-4)' }}>
          {ORDEM_COMPOSTO.map((comp) => (
            <span key={comp} className="apxtp-row" style={{ gap: 6 }}>
              <span
                className="apxtp-compound-badge"
                style={{ background: TYRE_HEX[comp], width: 20, height: 20, fontSize: 10 }}
                aria-hidden="true"
              >
                {TYRE_SHORT[comp]}
              </span>
              <span className="apxtp-sub">
                {TYRE_LABEL[comp]} · {contagem[comp] ?? 0} jogo(s)
              </span>
            </span>
          ))}
        </div>
      </div>

      <div className="apxtp-grid-2">
        <section className="apxtp-card" aria-labelledby="jogos-lista">
          <div className="apxtp-card-head">
            <h2 className="apxtp-card-title" id="jogos-lista">
              Jogos no inventário
            </h2>
            <label className="apxtp-row" style={{ gap: 6 }}>
              <Search size={14} aria-hidden="true" />
              <span className="apxtp-sub">Buscar jogo</span>
              <input
                type="search"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="S-02"
                aria-label="Buscar jogo por identificação"
                style={{
                  minHeight: 32,
                  padding: '0 8px',
                  borderRadius: 'var(--ds-radius-sm)',
                  border: '1px solid hsl(var(--ds-border))',
                  background: 'hsl(var(--ds-bg))',
                  color: 'hsl(var(--ds-text))',
                }}
              />
            </label>
          </div>

          <div className="apxtp-tabbar" role="group" aria-label="Filtro de jogos">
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
                className="apxtp-tab"
                aria-pressed={filtro === id}
                onClick={() => setFiltro(id)}
                style={
                  filtro === id
                    ? {
                        color: 'hsl(var(--ds-primary))',
                        borderBottomColor: 'hsl(var(--ds-primary))',
                      }
                    : undefined
                }
              >
                {rotulo}
              </button>
            ))}
          </div>

          <p className="apxtp-sub" role="status">
            Mostrando {filtrados.length} de {todos.length} jogos.
          </p>

          <div className="apxtp-tablewrap">
            <table className="apxtp-table">
              <caption className="apxtp-sub" style={{ textAlign: 'left', padding: 8 }}>
                Inventário físico do carro {ctx.carIndex}. Clique numa linha para ver o detalhe.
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
                      <td colSpan={5} style={{ padding: 0 }}>
                        <button
                          type="button"
                          className="apxtp-rowbtn"
                          aria-pressed={isSel}
                          aria-label={`Selecionar jogo ${s.id}, ${TYRE_LABEL[s.compound]}, ${vida.toFixed(0)} por cento de vida`}
                          onClick={() => onSelecionar(isSel ? null : s.id)}
                          style={{ padding: 'var(--ds-space-3)' }}
                        >
                          <img
                            className="apxtp-tyre-img"
                            src={compoundImageUrl(s.compound)}
                            alt={`Pneu ${TYRE_LABEL[s.compound]}`}
                            loading="lazy"
                            width={44}
                            height={44}
                          />
                          <span className="apxtp-num">{s.id}</span>
                          <span className="apxtp-row" style={{ gap: 6 }}>
                            <span
                              className="apxtp-compound-badge"
                              style={{
                                background: TYRE_HEX[s.compound],
                                width: 20,
                                height: 20,
                                fontSize: 10,
                              }}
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
                          <span className="apxtp-row" style={{ gap: 8 }}>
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
              {jogoSelecionado ? jogoSelecionado.id : 'Nenhum'}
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
      <img
        className="apxtp-tyre-img apxtp-tyre-img--lg"
        src={compoundImageUrl(jogo.compound)}
        alt={`Pneu ${TYRE_LABEL[jogo.compound]}`}
        width={132}
        height={132}
      />
      <div className="apxtp-row" style={{ gap: 8 }}>
        <span
          className="apxtp-compound-badge"
          style={{ background: TYRE_HEX[jogo.compound] }}
          aria-hidden="true"
        >
          {TYRE_SHORT[jogo.compound]}
        </span>
        <strong>{TYRE_LABEL[jogo.compound]}</strong>
        <span className="apxtp-tag apxtp-tag--ok">{conditionLabel(jogo)}</span>
      </div>

      <div>
        <p className="apxtp-card-eyebrow">Vida restante</p>
        <div className="apxtp-life">
          <span className="apxtp-life-track">
            <span
              className={`apxtp-life-fill apxtp-life-fill--${lifeTone(jogo)}`}
              style={{ width: `${vida}%` }}
            />
          </span>
          <span className="apxtp-num">{vida.toFixed(0)}%</span>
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
          label="Sessão"
          value="Treino Livre"
          hint={carro ? `Carro ${carro.carIndex} · ${carro.driverName}` : ''}
          small
        />
        <Stat label="Stints concluídos" value="0" hint="Nenhum teste registrado" />
        <Stat label="Voltas analisadas" value="0" hint="Voltas rápidas" />
        <Stat label="Condição atual" value="—" hint="Sem leitura de pista" small />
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
              <span className="apxtp-note-title">Coleta de stint ainda não conectada</span>
              A gravação do stint no Treino Livre entra nesta missão no bloco P3. Até lá, esta aba
              não mostra curva desenhada para preencher a tela.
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
              <div className="apxtp-row" key={comp} style={{ justifyContent: 'space-between' }}>
                <span className="apxtp-row" style={{ gap: 8 }}>
                  <span
                    className="apxtp-compound-badge"
                    style={{ background: TYRE_HEX[comp], width: 22, height: 22, fontSize: 11 }}
                    aria-hidden="true"
                  >
                    {TYRE_SHORT[comp]}
                  </span>
                  {TYRE_LABEL[comp]}
                </span>
                <span className="apxtp-tag apxtp-tag--muted">Sem teste</span>
              </div>
            ))}
          </div>
          <p className="apxtp-sub">
            Cobertura zero é dita como zero. {contagem.SOFT ?? 0} jogo(s) macio no estoque,{' '}
            {contagem.MEDIUM ?? 0} médio(s), {contagem.HARD ?? 0} duro(s).
          </p>
        </section>
      </div>
    </div>
  )
}

/* ============================================================== aba 4 */

function AbaComparador({ ctx, onIrPara }: { ctx: TyrePageContext; onIrPara: (a: AbaId) => void }) {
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
        <Stat label="Base da previsão" value="Sem dados" hint="Nenhum stint registrado" small />
      </div>

      <div className="apxtp-note apxtp-note--warn">
        <AlertTriangle size={16} aria-hidden="true" />
        <div>
          <span className="apxtp-note-title">Comparador entra no P3</span>
          Os planos serão calculados pelo mesmo núcleo físico que decide a corrida. Enquanto essa
          ligação não existe, esta aba não inventa tempo total nem vencedor.
        </div>
      </div>

      <div className="apxtp-grid-3">
        {['Plano A', 'Plano B', 'Plano C'].map((nome) => (
          <section className="apxtp-plan" key={nome} aria-label={`${nome} indisponível`}>
            <div className="apxtp-plan-head">
              <span className="apxtp-plan-name">{nome}</span>
              <span className="apxtp-tag apxtp-tag--muted">Sem plano</span>
            </div>
            <p className="apxtp-sub">
              Nenhum plano criado para este fim de semana. Janela de previsão vazia — não há tempo
              total a comparar.
            </p>
            <div className="apxtp-plan-total" aria-label="Tempo total indisponível">
              —
            </div>
          </section>
        ))}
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
