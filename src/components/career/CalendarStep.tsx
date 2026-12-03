/**
 * CalendarStep — ETAPA 5 do CustomCareerWizard (APEX201-REDESIGN-CALENDARIO).
 *
 * Redesign APENAS de interface: consome o CSS escopado
 * career-wizard-calendar.css (classes apx5cal, apx5cat, apx5spr, apx5ext)
 * e o CircuitDossier já existentes. NENHUMA lógica de estado vive aqui — todos
 * os estados e handlers continuam no CustomCareerWizard e chegam via props,
 * com reordenar/remover/Restaurar 2026/Limpar usando exatamente os mesmos
 * setters (setSelectedCircuitIds) de antes.
 *
 * Três abas INTERNAS (não são etapas do wizard):
 *   Calendário — lista ordenada (45%) + catálogo com foto oficial (55%)
 *   Sprints    — resumo + grade de toggle por circuito
 *   Extras     — APEX Challenger + Pilotos Lendários
 *
 * Mobile (≤767px): seletor secundário "Selecionados | Catálogo" na aba
 * Calendário, ficha do circuito em bottom sheet (CircuitDossier), coluna única.
 */
import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, MapPin, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react'
import type { Circuit } from '@/data/game'
import { activeCircuits, circuits, teams } from '@/data/game'
import { circuitPhotoUrl } from '@/data/circuitCalendarData'
import { CALENDAR_2026_ROUNDS } from '@/services/calendarService'
import type { CalendarRoundConfig, CalendarValidationResult } from '@/services/calendarService'
import { CHALLENGER_2026_LINEUP, CHALLENGER_2026_TEAM_IDS } from '@/data/challengerPreset'
import { assets } from '@/lib/assets'
import { CountryFlag } from '@/components/career/CountryFlag'
import { CircuitDossier } from '@/components/career/CircuitDossier'

type AbaInterna = 'calendario' | 'sprints' | 'extras'

interface Props {
  rounds: CalendarRoundConfig[]
  selectedCircuitIds: string[]
  setSelectedCircuitIds: React.Dispatch<React.SetStateAction<string[]>>
  sprintCircuitIds: string[]
  toggleSprintCircuit: (circuitId: string) => void
  calendarCheck: CalendarValidationResult
  challengerEnabled: boolean
  setChallengerEnabled: (v: boolean) => void
  selectedChallengerTeamIds: string[]
  setSelectedChallengerTeamIds: React.Dispatch<React.SetStateAction<string[]>>
  legendsEnabled: boolean
  setLegendsEnabled: (v: boolean) => void
  selectedLegendIds: string[]
  setSelectedLegendIds: React.Dispatch<React.SetStateAction<string[]>>
  selectedTeams: string[]
  setSelectedTeams: React.Dispatch<React.SetStateAction<string[]>>
  /** Lendas resolvidas (id + nome) a partir de LEGEND_DRIVER_IDS do wizard. */
  legendOptions: Array<{ id: string; nome: string }>
}

const formatoKm = (n: number) =>
  n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

const iniciais = (nome: string) =>
  nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')

/** Cartão do catálogo: corpo clicável abre a ficha; botão Adicionar só inclui. */
function CatalogoCartao({
  circuit,
  noCalendario,
  onAbrirFicha,
  onAdicionar,
}: {
  circuit: Circuit
  noCalendario: boolean
  onAbrirFicha: () => void
  onAdicionar: () => void
}) {
  const [fotoFalhou, setFotoFalhou] = useState(false)
  const foto = circuitPhotoUrl(circuit.id)

  return (
    <div className="apx5cat-card">
      <button
        type="button"
        className="apx5cat-corpo"
        onClick={onAbrirFicha}
        aria-label={`Abrir ficha do circuito ${circuit.nome}`}
      >
        <span className="apx5cat-foto">
          {foto && !fotoFalhou ? (
            <img
              src={foto}
              alt={`Foto panorâmica de ${circuit.nome}`}
              loading="lazy"
              decoding="async"
              width={440}
              height={248}
              onError={() => setFotoFalhou(true)}
            />
          ) : (
            <span className="apx5cat-foto-fallback" aria-hidden="true">
              Foto indisponível
            </span>
          )}
        </span>
        <span className="apx5cat-linha1">
          <CountryFlag codigo={circuit.codigoPais} width={16} />
          <span className="apx5cat-nome">{circuit.nome}</span>
        </span>
        <span className="apx5cat-meta">
          {formatoKm(circuit.extensaoKm)} km · {circuit.tipo} · {circuit.pais}
        </span>
      </button>
      <div className="apx5cat-rodape">
        <img
          src={circuit.svgPath}
          alt=""
          aria-hidden="true"
          loading="lazy"
          className="apx5cat-tracado"
        />
        {noCalendario ? (
          <span className="apx5badge apx5badge--ciano">No calendário</span>
        ) : (
          <button type="button" className="apx5cat-add" onClick={onAdicionar}>
            <Plus className="w-3 h-3" aria-hidden="true" />
            Adicionar
          </button>
        )}
      </div>
    </div>
  )
}

export function CalendarStep({
  rounds,
  selectedCircuitIds,
  setSelectedCircuitIds,
  sprintCircuitIds,
  toggleSprintCircuit,
  calendarCheck,
  challengerEnabled,
  setChallengerEnabled,
  selectedChallengerTeamIds,
  setSelectedChallengerTeamIds,
  legendsEnabled,
  setLegendsEnabled,
  selectedLegendIds,
  setSelectedLegendIds,
  selectedTeams,
  setSelectedTeams,
  legendOptions,
}: Props) {
  const [aba, setAba] = useState<AbaInterna>('calendario')
  // Seletor secundário mobile da aba Calendário.
  const [vistaMobile, setVistaMobile] = useState<'selecionados' | 'catalogo'>('selecionados')
  const [busca, setBusca] = useState('')
  const [fichaId, setFichaId] = useState<string | null>(null)

  const sprintCount = rounds.filter((r) => sprintCircuitIds.includes(r.circuit_id)).length

  /** Catálogo = circuitos ATIVOS (41), filtro por nome/país/tipo. */
  const catalogo = useMemo(() => {
    const q = busca.trim().toLowerCase()
    if (!q) return activeCircuits
    return activeCircuits.filter(
      (c) =>
        c.nome.toLowerCase().includes(q) ||
        c.pais.toLowerCase().includes(q) ||
        c.tipo.toLowerCase().includes(q),
    )
  }, [busca])

  const circuitoDaFicha = fichaId ? circuits.find((c) => c.id === fichaId) : undefined

  const subir = (idx: number) =>
    setSelectedCircuitIds((prev) => {
      const next = [...prev]
      ;[next[idx - 1], next[idx]] = [next[idx], next[idx - 1]]
      return next
    })

  const descer = (idx: number) =>
    setSelectedCircuitIds((prev) => {
      const next = [...prev]
      ;[next[idx + 1], next[idx]] = [next[idx], next[idx + 1]]
      return next
    })

  const remover = (circuitId: string) =>
    setSelectedCircuitIds((prev) => prev.filter((x) => x !== circuitId))

  const abas: Array<{ id: AbaInterna; rotulo: string; contador?: number }> = [
    { id: 'calendario', rotulo: 'Calendário', contador: rounds.length },
    { id: 'sprints', rotulo: 'Sprints', contador: sprintCount },
  ]

  const fichaProps = circuitoDaFicha
    ? (() => {
        const pos = selectedCircuitIds.indexOf(circuitoDaFicha.id)
        return {
          circuit: circuitoDaFicha,
          posicaoNoCalendario: pos >= 0 ? pos + 1 : null,
          onAdicionar:
            pos < 0 && circuitoDaFicha.active
              ? () => setSelectedCircuitIds((prev) => [...prev, circuitoDaFicha.id])
              : undefined,
          onClose: () => setFichaId(null),
        }
      })()
    : null

  return (
    <div className="apx5cal">
      {/* Abas internas — Calendário | Sprints | Extras */}
      <div className="apx5cal-abas" role="tablist" aria-label="Seções do calendário">
        {(
          [...abas, { id: 'extras' as const, rotulo: 'Extras', contador: undefined }] as Array<{
            id: AbaInterna
            rotulo: string
            contador?: number
          }>
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={aba === t.id}
            className="apx5cal-aba"
            onClick={() => setAba(t.id)}
          >
            {t.rotulo}
            {typeof t.contador === 'number' && (
              <span className="apx5cal-aba-contador">{t.contador}</span>
            )}
          </button>
        ))}
      </div>

      {aba === 'calendario' && (
        <>
          {/* Mobile: seletor secundário (Selecionados | Catálogo). */}
          <div className="apx5cal-mobswitch" role="tablist" aria-label="Vista do calendário">
            <button
              type="button"
              className={vistaMobile === 'selecionados' ? 'on' : ''}
              aria-pressed={vistaMobile === 'selecionados'}
              onClick={() => setVistaMobile('selecionados')}
            >
              Selecionados ({rounds.length})
            </button>
            <button
              type="button"
              className={vistaMobile === 'catalogo' ? 'on' : ''}
              aria-pressed={vistaMobile === 'catalogo'}
              onClick={() => setVistaMobile('catalogo')}
            >
              Catálogo
            </button>
          </div>

          <div className="apx5cal-cols">
            {/* Coluna esquerda — calendário selecionado, na ordem do jogador. */}
            <section
              className={`apx5cal-col ${vistaMobile === 'catalogo' ? 'apx5cal-col--moboff' : ''}`}
              aria-label="Calendário selecionado"
            >
              <div className="apx5cal-col-cab">
                <h3>Calendário da temporada</h3>
                <div className="apx5cal-col-acoes">
                  <button
                    type="button"
                    className="apx5cal-acao"
                    onClick={() => setSelectedCircuitIds([...CALENDAR_2026_ROUNDS])}
                    title="Restaurar o calendário oficial de 2026"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Restaurar 2026
                  </button>
                  <button
                    type="button"
                    className="apx5cal-acao apx5cal-acao--remover"
                    onClick={() => setSelectedCircuitIds([])}
                    title="Remover todas as etapas"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Limpar
                  </button>
                </div>
              </div>
              <p className="apx5cal-contador">
                {rounds.length} etapas · {sprintCount} com Sprint · sem limite de etapas
              </p>

              {rounds.length === 0 ? (
                <p className="apx5cal-vazio">Nenhum circuito selecionado. Escolha no catálogo.</p>
              ) : (
                <ul className="apx5cal-lista">
                  {rounds.map((r, idx) => (
                    <li key={r.circuit_id} className="apx5cal-linha">
                      <span className="apx5cal-num">{idx + 1}</span>
                      <CountryFlag codigo={r.country_code} width={16} />
                      <button
                        type="button"
                        className="apx5cal-nome apx5cal-nome--link"
                        onClick={() => setFichaId(r.circuit_id)}
                        aria-label={`Abrir ficha do circuito ${r.track_name}`}
                        title="Abrir ficha do circuito"
                      >
                        {r.track_name}
                      </button>
                      {sprintCircuitIds.includes(r.circuit_id) && (
                        <span className="apx5badge apx5badge--ciano">Sprint</span>
                      )}
                      {challengerEnabled && r.round % 2 === 0 && (
                        <span className="apx5badge apx5badge--ouro">Challenger</span>
                      )}
                      <span className="apx5cal-acoes">
                        <button
                          type="button"
                          className="apx5cal-acao"
                          disabled={idx === 0}
                          onClick={() => subir(idx)}
                          aria-label={`Subir ${r.track_name}`}
                          title="Subir"
                        >
                          <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="apx5cal-acao"
                          disabled={idx === rounds.length - 1}
                          onClick={() => descer(idx)}
                          aria-label={`Descer ${r.track_name}`}
                          title="Descer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="apx5cal-acao apx5cal-acao--remover"
                          onClick={() => remover(r.circuit_id)}
                          aria-label={`Remover ${r.track_name}`}
                          title="Remover"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {!calendarCheck.valid && (
                <div className="apx5cal-erros" role="alert">
                  <div className="apx5cal-erros-titulo">Calendário inválido</div>
                  <ul>
                    {calendarCheck.errors.map((e, i) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            {/* Coluna direita — catálogo de circuitos com foto oficial. */}
            <section
              className={`apx5cal-col ${vistaMobile === 'selecionados' ? 'apx5cal-col--moboff' : ''}`}
              aria-label="Catálogo de circuitos"
            >
              <div className="apx5cal-col-cab">
                <h3>Catálogo de circuitos</h3>
              </div>
              <div className="apx5cat-busca">
                <MapPin className="w-4 h-4" aria-hidden="true" />
                <input
                  type="search"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar por nome, país ou tipo…"
                  aria-label="Buscar circuito por nome, país ou tipo"
                />
                {busca && (
                  <button type="button" onClick={() => setBusca('')} aria-label="Limpar busca">
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
                <Search className="w-4 h-4" aria-hidden="true" />
              </div>

              <div className="apx5cat-grid">
                {catalogo.map((c) => (
                  <CatalogoCartao
                    key={c.id}
                    circuit={c}
                    noCalendario={selectedCircuitIds.includes(c.id)}
                    onAbrirFicha={() => setFichaId(c.id)}
                    onAdicionar={() => setSelectedCircuitIds((prev) => [...prev, c.id])}
                  />
                ))}
                {catalogo.length === 0 && (
                  <p className="apx5cal-vazio">Nenhum circuito encontrado para a busca.</p>
                )}
              </div>
            </section>
          </div>
        </>
      )}

      {aba === 'sprints' && (
        <div className="apx5cal-cols">
          <section className="apx5cal-col" aria-label="Resumo das sprints">
            <div className="apx5cal-col-cab">
              <h3>Sprints da temporada</h3>
            </div>
            <p className="apx5spr-nota">
              A Sprint é vinculada ao CIRCUITO, não à posição: ao reordenar o calendário, a Sprint
              acompanha o circuito.
            </p>
            {rounds.length === 0 ? (
              <p className="apx5cal-vazio">Nenhuma etapa no calendário ainda.</p>
            ) : (
              <ul className="apx5cal-lista">
                {rounds.map((r, idx) => (
                  <li key={r.circuit_id} className="apx5cal-linha">
                    <span className="apx5cal-num">{idx + 1}</span>
                    <CountryFlag codigo={r.country_code} width={16} />
                    <button
                      type="button"
                      className="apx5cal-nome apx5cal-nome--link"
                      onClick={() => setFichaId(r.circuit_id)}
                      aria-label={`Abrir ficha do circuito ${r.track_name}`}
                      title="Abrir ficha do circuito"
                    >
                      {r.track_name}
                    </button>
                    {sprintCircuitIds.includes(r.circuit_id) && (
                      <span className="apx5badge apx5badge--ciano">Sprint</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <p className="apx5cal-contador" style={{ marginTop: 8 }}>
              Total: <strong>{sprintCount}</strong> etapas com Sprint
            </p>
          </section>

          <section className="apx5cal-col" aria-label="Selecionar sprints">
            <div className="apx5cal-col-cab">
              <h3>Marcar Sprint por circuito</h3>
            </div>
            {rounds.length === 0 ? (
              <p className="apx5cal-vazio">Adicione etapas na aba Calendário primeiro.</p>
            ) : (
              <div className="apx5spr-grid">
                {rounds.map((r, idx) => {
                  const on = sprintCircuitIds.includes(r.circuit_id)
                  const circ = circuits.find((c) => c.id === r.circuit_id)
                  return (
                    <button
                      key={r.circuit_id}
                      type="button"
                      className={`apx5spr-card ${on ? 'apx5spr-card--on' : ''}`}
                      onClick={() => toggleSprintCircuit(r.circuit_id)}
                      aria-pressed={on}
                    >
                      <span className="apx5spr-topo">
                        <span className="apx5spr-etapa">{idx + 1}</span>
                        <CountryFlag codigo={r.country_code} width={14} />
                        <span className="apx5spr-nome">{r.track_name}</span>
                      </span>
                      {circ && (
                        <img
                          src={circ.svgPath}
                          alt=""
                          aria-hidden="true"
                          loading="lazy"
                          className="apx5spr-tracado"
                        />
                      )}
                      <span className="apx5spr-estado">{on ? 'Sprint' : 'GP único'}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {aba === 'extras' && (
        <>
          {/* ENTREGA-04 — APEX Challenger. */}
          <section className="apx5ext-painel" aria-label="APEX Challenger">
            <label className="apx5ext-chave">
              <input
                type="checkbox"
                checked={challengerEnabled}
                onChange={(e) => {
                  setChallengerEnabled(e.target.checked)
                  if (!e.target.checked) setSelectedChallengerTeamIds([])
                  else setSelectedChallengerTeamIds([...CHALLENGER_2026_TEAM_IDS])
                }}
              />
              Incluir a APEX Challenger nesta carreira
            </label>
            {/* Comportamento canônico: a lista padrão é CHALLENGER_2026_TEAM_IDS. */}
            <input
              type="hidden"
              aria-hidden="true"
              value={challengerEnabled ? selectedChallengerTeamIds.join(',') : ''}
              readOnly
            />
            {challengerEnabled && (
              <>
                <p className="apx5ext-nota">
                  A Challenger é um campeonato independente: grid próprio, calendário nas etapas
                  pares da F1, pontuação 10-8-6-5-4-3-2-1 e dois mundiais próprios. Uma equipe fica
                  em um campeonato só — ao entrar na Challenger, ela sai da F1.
                </p>
                <div className="apx5ext-contagens">
                  <span>F1: {selectedTeams.length} equipes</span>
                  <span className="apx5badge apx5badge--ouro">
                    Challenger: {selectedChallengerTeamIds.length} equipes
                  </span>
                  <span>{selectedChallengerTeamIds.length * 3} contratos na Challenger</span>
                </div>
                <div className="apx5ext-grid">
                  {CHALLENGER_2026_LINEUP.map((l) => {
                    const on = selectedChallengerTeamIds.includes(l.teamId)
                    return (
                      <button
                        key={l.teamId}
                        type="button"
                        className={`apx5ext-equipe ${on ? 'apx5ext-equipe--ouro' : ''}`}
                        onClick={() => {
                          setSelectedChallengerTeamIds((prev) =>
                            prev.includes(l.teamId)
                              ? prev.filter((x) => x !== l.teamId)
                              : [...prev, l.teamId],
                          )
                          // Mesma equipe não pode estar nos dois campeonatos.
                          if (!on) {
                            setSelectedTeams((prev) => prev.filter((x) => x !== l.teamId))
                          }
                        }}
                        aria-pressed={on}
                      >
                        <img
                          src={assets.emblem(l.teamId)}
                          alt=""
                          aria-hidden="true"
                          loading="lazy"
                          className="apx5ext-emblema"
                          width={28}
                          height={28}
                        />
                        <span className="apx5ext-equipe-nome">{l.teamName}</span>
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </section>

          {/* ENTREGA-03: pilotos lendários (opcional). */}
          <section className="apx5ext-painel" aria-label="Pilotos lendários">
            <label className="apx5ext-chave">
              <input
                type="checkbox"
                checked={legendsEnabled}
                onChange={(e) => {
                  setLegendsEnabled(e.target.checked)
                  if (!e.target.checked) setSelectedLegendIds([])
                }}
              />
              Incluir pilotos lendários nesta carreira
            </label>
            {legendsEnabled && (
              <>
                <p className="apx5ext-nota">
                  Lendas entram como pilotos livres no mercado — não ocupam vaga de titular
                  automaticamente e não alteram as escalações.
                </p>
                <div className="apx5ext-contagens">
                  <span className="apx5badge apx5badge--ouro">
                    Selecionados: {selectedLegendIds.length}
                  </span>
                </div>
                <div className="apx5ext-grid">
                  {legendOptions.map((d) => {
                    const on = selectedLegendIds.includes(d.id)
                    return (
                      <button
                        key={d.id}
                        type="button"
                        className={`apx5ext-equipe ${on ? 'apx5ext-piloto--ouro' : ''}`}
                        onClick={() =>
                          setSelectedLegendIds((prev) =>
                            prev.includes(d.id) ? prev.filter((x) => x !== d.id) : [...prev, d.id],
                          )
                        }
                        aria-pressed={on}
                      >
                        <span
                          className="apx5ext-emblema apx5ext-emblema--fallback"
                          aria-hidden="true"
                        >
                          {iniciais(d.nome)}
                        </span>
                        <span className="apx5ext-equipe-nome">{d.nome}</span>
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </section>
        </>
      )}

      {/* Ficha individual do circuito — modal (desktop) / bottom sheet (mobile). */}
      {fichaProps && <CircuitDossier {...fichaProps} />}
    </div>
  )
}

export default CalendarStep
