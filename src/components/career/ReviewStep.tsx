/**
 * ReviewStep — Central de Confirmação da Carreira (APEX201-REDESIGN-REVISAO).
 *
 * Etapa 8 da Carreira Personalizada: apresenta as configurações reais do
 * wizard em 4 blocos (Equipe, Universo, Calendário, Regulamento), com comandos
 * discretos de edição que navegam para a etapa correspondente (setStep).
 *
 * Componente de APRESENTAÇÃO: nenhum estado do wizard é alterado aqui — os
 * estados chegam prontos via props e a criação continua sendo 100% do
 * CustomCareerWizard (handleCreate com isSubmitting/canCreate/toast).
 *
 * Regras respeitadas:
 *  - APEX-ASSET-CANON-01: emblemas/carros/retratos/motores via resolvedores
 *    canônicos (assets.* de src/lib/assets.ts, circuitCalendarData.circuitPhotoUrl)
 *    — nada externo, nada do catálogo todo de fotos.
 *  - APEX-PORTRAIT-01: retratos com object-fit cover + object-position center
 *    top, sem distorção (classe .apx8rv-retrato).
 *  - APEX-CIRCUIT-CONTRAST-01: sem traçado nesta tela; fotos panorâmicas em
 *    moldura própria com borda escura.
 *  - APEX-I18N-ERRORS: todo texto em pt-BR com terminologia APEX.
 *
 * Fotos de circuito: apenas abertura/encerramento, lazy loading — nunca todas
 * de uma vez. O modal de calendário completo lista as etapas com badges de
 * Sprint/Challenger (padrão visual da etapa 5).
 */
import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, Pencil, X } from 'lucide-react'
import { teams, drivers, engines, managers, circuits } from '@/data/game'
import { challengerF1Rounds } from '@/data/challengerPreset'
import { circuitPhotoUrl } from '@/data/circuitCalendarData'
import { assets } from '@/lib/assets'
import { CountryFlag } from '@/components/career/CountryFlag'
import type { CalendarRoundConfig } from '@/services/calendarService'

/** Etapas que cada comando de edição aponta (setStep do próprio wizard). */
const ETAPAS = {
  identidade: 1,
  universo: 2,
  escalacoes: 3,
  motores: 4,
  calendario: 5,
  regulamento: 6,
  equipe: 7,
} as const

export interface ReviewStepProps {
  /* Identidade */
  careerName: string
  initialYear: number
  /* Universo */
  selectedTeams: string[]
  challengerEnabled: boolean
  selectedChallengerTeamIds: string[]
  legendsEnabled: boolean
  selectedLegendIds: string[]
  /* Escalações (mesma forma do estado `lineups` do wizard). */
  lineups: Record<
    string,
    { driver1Id: string; driver2Id: string; reserveDriverId: string; engineId: string }
  >
  /* Calendário */
  rounds: CalendarRoundConfig[]
  sprintCircuitIds: string[]
  /* Regulamento */
  gpPoints: number[]
  sprintPoints: number[]
  poleBonus: number
  fastestLapBonus: number
  financialCap: number
  engineAllocation: number
  /* Equipe gerenciada */
  selectedManagerId: string
  managedTeamId: string
  managedTeamIsChallenger: boolean
  powerFactor: number
  /* Validações existentes do wizard (mesmos objetos, sem recriar regras). */
  driverConflicts: string[]
  calendarValid: boolean
  calendarErrors: string[]
  /* Navegação existente do wizard. */
  onEditar: (etapa: number) => void
}

const formatoUSD = (n: number) => `US$ ${n.toLocaleString('pt-BR')}`

/** Célula "posição + pontos" da tabela compacta de pontuação. */
function CelulaPonto({ pos, pts }: { pos: number; pts: number }) {
  return (
    <span className="apx8rv-ponto">
      <span className="apx8rv-ponto-pos">{pos}º</span>
      <span className="apx8rv-ponto-pts">{pts}</span>
    </span>
  )
}

interface PainelResumoProps {
  titulo: string
  resumo: string
  corClasse: string
  children: React.ReactNode
}

/** Painel expansível usado no mobile (resumo no cabeçalho recolhido). */
function PainelResumo({ titulo, resumo, corClasse, children }: PainelResumoProps) {
  const [aberto, setAberto] = useState(false)
  return (
    <section className={`apx8rv-painel ${corClasse}`} aria-label={titulo}>
      <button
        type="button"
        className="apx8rv-painel-cab"
        aria-expanded={aberto}
        onClick={() => setAberto((v) => !v)}
      >
        <span className="apx8rv-painel-titulo">{titulo}</span>
        <span className="apx8rv-painel-resumo">{resumo}</span>
        <ChevronDown
          className={`apx8rv-painel-seta ${aberto ? 'apx8rv-painel-seta--up' : ''}`}
          aria-hidden="true"
        />
      </button>
      {aberto && <div className="apx8rv-painel-corpo">{children}</div>}
    </section>
  )
}

export function ReviewStep(props: ReviewStepProps) {
  const {
    careerName,
    initialYear,
    selectedTeams,
    challengerEnabled,
    selectedChallengerTeamIds,
    legendsEnabled,
    selectedLegendIds,
    lineups,
    rounds,
    sprintCircuitIds,
    gpPoints,
    sprintPoints,
    poleBonus,
    fastestLapBonus,
    financialCap,
    engineAllocation,
    selectedManagerId,
    managedTeamId,
    managedTeamIsChallenger,
    powerFactor,
    driverConflicts,
    calendarValid,
    calendarErrors,
    onEditar,
  } = props

  /* ---------------- Bloco 1 — SUA CARREIRA E EQUIPE ---------------- */
  const team = teams.find((t) => t.id === managedTeamId) || null
  const manager = selectedManagerId
    ? managers.find((m) => m.id === selectedManagerId) || null
    : null
  const lineup = lineups[managedTeamId]
  const d1 = lineup?.driver1Id ? drivers.find((d) => d.id === lineup.driver1Id) : null
  const d2 = lineup?.driver2Id ? drivers.find((d) => d.id === lineup.driver2Id) : null
  const res = lineup?.reserveDriverId ? drivers.find((d) => d.id === lineup.reserveDriverId) : null
  const engine = lineup?.engineId
    ? engines.find((e) => e.id === lineup.engineId) || null
    : team?.engineId
      ? engines.find((e) => e.id === team.engineId) || null
      : null

  /* ---------------- Bloco 2 — UNIVERSO ---------------- */
  const titularesF1 = selectedTeams.length * 2
  const reservasF1 = selectedTeams.filter((t) => lineups[t]?.reserveDriverId).length
  const fornecedores = new Set<string>()
  for (const tId of selectedTeams) {
    const id = lineups[tId]?.engineId || teams.find((t) => t.id === tId)?.engineId
    if (id) fornecedores.add(id)
  }
  const nomesFornecedores = [...fornecedores]
    .map((id) => engines.find((e) => e.id === id)?.nome)
    .filter((n): n is string => Boolean(n))
  const etapasChallenger = challengerEnabled ? challengerF1Rounds(rounds.length).length : 0

  /* ---------------- Bloco 3 — CALENDÁRIO ---------------- */
  const sprints = rounds.filter((r) => sprintCircuitIds.includes(r.circuit_id))
  const primeira = rounds[0]
  const ultima = rounds[rounds.length - 1]
  const circuitoDe = (circuitId?: string) => circuits.find((c) => c.id === circuitId) || null
  const circuitoAbertura = circuitoDe(primeira?.circuit_id)
  const circuitoEncerramento = circuitoDe(ultima?.circuit_id)

  /* Modal de calendário completo. */
  const [modalCalendario, setModalCalendario] = useState(false)
  const modalPainelRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!modalCalendario) return
    const antes = document.activeElement as HTMLElement | null
    modalPainelRef.current?.focus()
    const noKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setModalCalendario(false)
    }
    document.addEventListener('keydown', noKey)
    const overflowAnterior = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', noKey)
      document.body.style.overflow = overflowAnterior
      antes?.focus?.()
    }
  }, [modalCalendario])

  const etapaChallenger = (round?: CalendarRoundConfig) =>
    challengerEnabled && round ? challengerF1Rounds(rounds.length).includes(round.round) : false

  /* Conteúdo interno dos 4 blocos, compartilhado entre desktop e mobile. */
  const conteudoEquipe = (
    <div className="apx8rv-equipe-grid">
      <div className="apx8rv-equipe-id">
        <h3 className="apx8rv-nome">{careerName}</h3>
        <p className="apx8rv-temporada">Temporada inicial {initialYear}</p>
        <div className="apx8rv-gestor">
          {manager?.image && (
            <img
              src={manager.image}
              alt={`Retrato do arquétipo ${manager.displayName}`}
              className="apx8rv-retrato apx8rv-retrato--gestor"
              loading="lazy"
              width={56}
              height={56}
            />
          )}
          <div>
            <span className="apx8rv-micro">Arquétipo do gestor</span>
            <span className="apx8rv-valor">{manager?.displayName || '—'}</span>
          </div>
        </div>
        <div className="apx8rv-gestor">
          <div>
            <span className="apx8rv-micro">Participação da equipe</span>
            <span className="apx8rv-valor">{powerFactor}%</span>
          </div>
        </div>
        <button
          type="button"
          className="apx8rv-editar apx8rv-editar--inline"
          onClick={() => onEditar(ETAPAS.identidade)}
        >
          <Pencil className="w-3 h-3" aria-hidden="true" /> Editar identidade
        </button>
      </div>
      <figure className="apx8rv-equipe-fig">
        <img
          src={assets.team(managedTeamId)}
          alt={`Carro da equipe ${team?.nome || ''}`}
          loading="lazy"
          className="apx8rv-carro"
        />
        <figcaption className="apx8rv-micro">
          Carro {team?.nome || ''} — temporada {initialYear}
        </figcaption>
      </figure>
      <div className="apx8rv-equipe-dados">
        <div className="apx8rv-linha-equipe">
          {team && (
            <img
              src={assets.emblem(team.id)}
              alt=""
              aria-hidden="true"
              loading="lazy"
              width={40}
              height={40}
              className="apx8rv-emblema"
            />
          )}
          <div>
            <span className="apx8rv-micro">Equipe gerenciada</span>
            <span className="apx8rv-valor">
              {team?.nome || '—'}
              {managedTeamIsChallenger && (
                <span className="apx8badge apx8badge--ouro">· Challenger</span>
              )}
            </span>
            {team?.pais && <span className="apx8rv-micro">Nacionalidade: {team.pais}</span>}
          </div>
          <button
            type="button"
            className="apx8rv-editar apx8rv-editar--inline"
            onClick={() => onEditar(ETAPAS.equipe)}
          >
            <Pencil className="w-3 h-3" aria-hidden="true" /> Editar equipe
          </button>
        </div>
        {engine && (
          <div className="apx8rv-linha-equipe">
            <img
              src={assets.engine(engine.id)}
              alt=""
              aria-hidden="true"
              loading="lazy"
              width={32}
              height={32}
              className="apx8rv-emblema apx8rv-emblema--motor"
            />
            <div>
              <span className="apx8rv-micro">Fornecedor de motor</span>
              <span className="apx8rv-valor">{engine.nome}</span>
            </div>
            <button
              type="button"
              className="apx8rv-editar apx8rv-editar--inline"
              onClick={() => onEditar(ETAPAS.motores)}
            >
              <Pencil className="w-3 h-3" aria-hidden="true" /> Editar motores
            </button>
          </div>
        )}
        <ul className="apx8rv-pilotos">
          {[
            { d: d1, rotulo: 'Titular 1' },
            { d: d2, rotulo: 'Titular 2' },
            { d: res, rotulo: 'Reserva' },
          ].map(({ d, rotulo }) => (
            <li key={rotulo} className="apx8rv-piloto">
              {d ? (
                <img
                  src={assets.driver(d.id)}
                  alt={`Retrato de ${d.nome}`}
                  className="apx8rv-retrato"
                  loading="lazy"
                  width={40}
                  height={40}
                />
              ) : (
                <span className="apx8rv-retrato apx8rv-retrato--fallback" aria-hidden="true">
                  {rotulo[0]}
                </span>
              )}
              <div className="apx8rv-piloto-nome">
                <span className="apx8rv-micro">{rotulo}</span>
                <span className="apx8rv-valor">{d?.nome || '—'}</span>
              </div>
              {d?.pais && <span className="apx8rv-micro">{d.pais}</span>}
            </li>
          ))}
          <li className="apx8rv-pilotos-acoes">
            <button
              type="button"
              className="apx8rv-editar apx8rv-editar--inline"
              onClick={() => onEditar(ETAPAS.escalacoes)}
            >
              <Pencil className="w-3 h-3" aria-hidden="true" /> Editar escalações
            </button>
          </li>
        </ul>
      </div>
    </div>
  )

  const conteudoUniverso = (
    <div className="apx8rv-indicadores">
      <div className="apx8rv-ind apx8rv-ind--f1">
        <span className="apx8rv-ind-num">{selectedTeams.length}</span>
        <span className="apx8rv-ind-rotulo">Equipes na F1</span>
      </div>
      <div className="apx8rv-ind apx8rv-ind--f1">
        <span className="apx8rv-ind-num">{titularesF1}</span>
        <span className="apx8rv-ind-rotulo">Pilotos titulares</span>
      </div>
      <div className="apx8rv-ind apx8rv-ind--f1">
        <span className="apx8rv-ind-num">{reservasF1}</span>
        <span className="apx8rv-ind-rotulo">Pilotos reservas</span>
      </div>
      <div className="apx8rv-ind apx8rv-ind--f1">
        <span className="apx8rv-ind-num">{fornecedores.size}</span>
        <span className="apx8rv-ind-rotulo">Fornecedores de motor</span>
      </div>
      {nomesFornecedores.length > 0 && (
        <p className="apx8rv-ind-lista">{nomesFornecedores.join(' · ')}</p>
      )}
      <div className="apx8rv-ind-sep" aria-hidden="true" />
      {challengerEnabled ? (
        <>
          <div className="apx8rv-ind apx8rv-ind--ch">
            <span className="apx8rv-ind-num">{selectedChallengerTeamIds.length}</span>
            <span className="apx8rv-ind-rotulo">Equipes na Challenger</span>
          </div>
          <div className="apx8rv-ind apx8rv-ind--ch">
            <span className="apx8rv-ind-num">{selectedChallengerTeamIds.length * 2}</span>
            <span className="apx8rv-ind-rotulo">Pilotos titulares</span>
          </div>
          <div className="apx8rv-ind apx8rv-ind--ch">
            <span className="apx8rv-ind-num">{etapasChallenger}</span>
            <span className="apx8rv-ind-rotulo">Etapas da Challenger</span>
          </div>
        </>
      ) : (
        <div className="apx8rv-ind apx8rv-ind--neutro">
          <span className="apx8rv-ind-num">—</span>
          <span className="apx8rv-ind-rotulo">Challenger fora desta carreira</span>
        </div>
      )}
      <div className="apx8rv-ind-sep" aria-hidden="true" />
      {legendsEnabled ? (
        <div className="apx8rv-ind apx8rv-ind--lendas">
          <span className="apx8rv-ind-num">{selectedLegendIds.length}</span>
          <span className="apx8rv-ind-rotulo">Lendas no mercado</span>
        </div>
      ) : (
        <div className="apx8rv-ind apx8rv-ind--neutro">
          <span className="apx8rv-ind-num">—</span>
          <span className="apx8rv-ind-rotulo">Lendas desativadas</span>
        </div>
      )}
    </div>
  )

  const conteudoCalendario = (
    <div className="apx8rv-cal">
      <div className="apx8rv-cal-contagens">
        <div className="apx8rv-ind apx8rv-ind--f1">
          <span className="apx8rv-ind-num">{rounds.length}</span>
          <span className="apx8rv-ind-rotulo">GPs</span>
        </div>
        <div className="apx8rv-ind apx8rv-ind--f1">
          <span className="apx8rv-ind-num">{sprints.length}</span>
          <span className="apx8rv-ind-rotulo">Sprints</span>
        </div>
        {challengerEnabled && (
          <div className="apx8rv-ind apx8rv-ind--ch">
            <span className="apx8rv-ind-num">{etapasChallenger}</span>
            <span className="apx8rv-ind-rotulo">Etapas Challenger</span>
          </div>
        )}
      </div>
      <div className="apx8rv-cal-abertura">
        {[
          { rotulo: 'Abertura', circ: circuitoAbertura, etapa: primeira },
          { rotulo: 'Encerramento', circ: circuitoEncerramento, etapa: ultima },
        ].map(({ rotulo, circ, etapa }) => (
          <figure key={rotulo} className="apx8rv-cal-fig">
            {circ && circuitPhotoUrl(circ.id) ? (
              <img
                src={circuitPhotoUrl(circ.id)!}
                alt={`Foto panorâmica de ${circ.nome}`}
                loading="lazy"
                width={240}
                height={135}
                className="apx8rv-cal-foto"
              />
            ) : (
              <div className="apx8rv-cal-foto apx8rv-cal-foto--fallback" aria-hidden="true">
                Foto indisponível
              </div>
            )}
            <figcaption>
              <span className="apx8rv-micro">{rotulo}</span>
              <span className="apx8rv-valor">
                {etapa ? `${etapa.round}. ${etapa.track_name}` : '—'}
              </span>
            </figcaption>
          </figure>
        ))}
      </div>
      <button
        type="button"
        className="apx8rv-btn-secundario"
        onClick={() => setModalCalendario(true)}
      >
        Consultar calendário completo
      </button>
    </div>
  )

  const conteudoRegulamento = (
    <div className="apx8rv-reg">
      <div className="apx8rv-reg-tabela" aria-label="Pontuação dos GPs">
        <span className="apx8rv-micro">Pontuação dos GPs</span>
        <div className="apx8rv-pontos">
          {gpPoints.map((p, i) => (
            <CelulaPonto key={i} pos={i + 1} pts={p} />
          ))}
        </div>
      </div>
      <div className="apx8rv-reg-tabela" aria-label="Pontuação das Sprints">
        <span className="apx8rv-micro">Pontuação das Sprints</span>
        <div className="apx8rv-pontos">
          {sprintPoints.length > 0 ? (
            sprintPoints.map((p, i) => <CelulaPonto key={i} pos={i + 1} pts={p} />)
          ) : (
            <span className="apx8rv-micro">Sem pontuação de Sprint configurada</span>
          )}
        </div>
      </div>
      <details className="apx8rv-complementar">
        <summary>Configurações complementares</summary>
        <div className="apx8rv-comp-grid">
          <div>
            <span className="apx8rv-micro">Bônus por pole</span>
            <span className="apx8rv-valor">+{poleBonus} pts</span>
          </div>
          <div>
            <span className="apx8rv-micro">Bônus por volta mais rápida</span>
            <span className="apx8rv-valor">+{fastestLapBonus} pts</span>
          </div>
          <div>
            <span className="apx8rv-micro">Teto orçamentário</span>
            <span className="apx8rv-valor">{formatoUSD(financialCap)}</span>
          </div>
          <div>
            <span className="apx8rv-micro">Unidades de potência por piloto</span>
            <span className="apx8rv-valor">{engineAllocation}</span>
          </div>
        </div>
      </details>
    </div>
  )

  return (
    <div className="apx8rv">
      {/* VISÃO DESKTOP — 4 blocos em uma única página. */}
      <div className="apx8rv-desktop">
        <section className="apx8rv-bloco apx8rv-bloco--equipe" aria-label="Sua carreira e equipe">
          <header className="apx8rv-cab">
            <h2>Sua carreira e equipe</h2>
          </header>
          {conteudoEquipe}
        </section>

        <section className="apx8rv-bloco" aria-label="Universo da carreira">
          <header className="apx8rv-cab">
            <h2>Universo da carreira</h2>
            <button
              type="button"
              className="apx8rv-editar"
              onClick={() => onEditar(ETAPAS.universo)}
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> Editar universo
            </button>
          </header>
          {conteudoUniverso}
        </section>

        <section className="apx8rv-bloco" aria-label="Calendário">
          <header className="apx8rv-cab">
            <h2>Calendário</h2>
            <button
              type="button"
              className="apx8rv-editar"
              onClick={() => onEditar(ETAPAS.calendario)}
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> Editar calendário
            </button>
          </header>
          {conteudoCalendario}
        </section>

        <section className="apx8rv-bloco" aria-label="Regulamento esportivo e financeiro">
          <header className="apx8rv-cab">
            <h2>Regulamento esportivo e financeiro</h2>
            <button
              type="button"
              className="apx8rv-editar"
              onClick={() => onEditar(ETAPAS.regulamento)}
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> Editar regulamento
            </button>
          </header>
          {conteudoRegulamento}
        </section>
      </div>

      {/* VISÃO MOBILE — cartão compacto + painéis expansíveis. */}
      <div className="apx8rv-mobile">
        <div className="apx8rv-mob-card">
          {team && (
            <img
              src={assets.emblem(team.id)}
              alt=""
              aria-hidden="true"
              loading="lazy"
              width={44}
              height={44}
              className="apx8rv-emblema"
            />
          )}
          <div>
            <span className="apx8rv-valor apx8rv-mob-nome">{careerName}</span>
            <span className="apx8rv-micro">
              {team?.nome || '—'}
              {managedTeamIsChallenger ? ' · Challenger' : ''} · {powerFactor}% ·{' '}
              {manager?.displayName || '—'}
            </span>
          </div>
        </div>

        <PainelResumo
          titulo="Escalações e motorização"
          resumo={`${titularesF1} titulares · ${fornecedores.size} fornecedores`}
          corClasse="apx8rv-painel--f1"
        >
          {conteudoEquipe}
        </PainelResumo>
        <PainelResumo
          titulo="Universo"
          resumo={`${selectedTeams.length} equipes F1 · ${
            challengerEnabled ? selectedChallengerTeamIds.length : 0
          } Challenger`}
          corClasse="apx8rv-painel--f1"
        >
          {conteudoUniverso}
        </PainelResumo>
        <PainelResumo
          titulo="Calendário"
          resumo={`${rounds.length} GPs · ${sprints.length} Sprints`}
          corClasse="apx8rv-painel--ciano"
        >
          {conteudoCalendario}
        </PainelResumo>
        <PainelResumo
          titulo="Regulamento"
          resumo={`${gpPoints[0] ?? 0} pts ao vencedor · teto ${formatoUSD(financialCap)}`}
          corClasse="apx8rv-painel--neutro"
        >
          {conteudoRegulamento}
        </PainelResumo>
      </div>

      {/* Validações existentes — claras e localizadas, sem novas regras. */}
      {(driverConflicts.length > 0 || !calendarValid || gpPoints.length === 0) && (
        <div className="apx8rv-bloco apx8rv-bloco--alerta" role="alert" aria-live="polite">
          <div className="apx8rv-alerta-titulo">
            <AlertTriangle className="w-4 h-4" aria-hidden="true" /> Inconsistências encontradas
          </div>
          <ul className="apx8rv-alerta-lista">
            {driverConflicts.length > 0 && (
              <li>
                {driverConflicts.length} conflito{driverConflicts.length === 1 ? '' : 's'} de
                escalação —{' '}
                <button type="button" onClick={() => onEditar(ETAPAS.escalacoes)}>
                  Editar escalações
                </button>
                <ul>
                  {driverConflicts.slice(0, 5).map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </li>
            )}
            {!calendarValid && (
              <li>
                Calendário inválido —{' '}
                <button type="button" onClick={() => onEditar(ETAPAS.calendario)}>
                  Editar calendário
                </button>
                <ul>
                  {calendarErrors.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </li>
            )}
            {gpPoints.length === 0 && (
              <li>
                Tabela de pontos do GP vazia —{' '}
                <button type="button" onClick={() => onEditar(ETAPAS.regulamento)}>
                  Editar regulamento
                </button>
              </li>
            )}
          </ul>
        </div>
      )}

      {driverConflicts.length === 0 && calendarValid && gpPoints.length > 0 && (
        <div className="apx8rv-bloco apx8rv-bloco--ok" aria-live="polite">
          <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> Tudo pronto para criar a carreira.
        </div>
      )}

      {/* Modal de calendário completo (desktop e mobile). */}
      {modalCalendario && (
        <div
          className="apx8rv-overlay"
          onClick={() => setModalCalendario(false)}
          role="presentation"
        >
          <div
            ref={modalPainelRef}
            role="dialog"
            aria-modal="true"
            aria-label="Calendário completo"
            tabIndex={-1}
            className="apx8rv-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="apx8rv-modal-cab">
              <h3>Calendário completo — {rounds.length} etapas</h3>
              <button
                type="button"
                className="apx8rv-fechar"
                onClick={() => setModalCalendario(false)}
                aria-label="Fechar calendário completo"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </header>
            <div className="apx8rv-modal-corpo">
              {rounds.length === 0 ? (
                <p>Nenhuma etapa selecionada.</p>
              ) : (
                <ul className="apx8rv-modal-lista">
                  {rounds.map((r) => (
                    <li key={r.circuit_id} className="apx8rv-modal-linha">
                      <span className="apx8rv-modal-num">{r.round}</span>
                      <CountryFlag codigo={r.country_code} width={16} />
                      <span className="apx8rv-modal-nome">{r.track_name}</span>
                      {sprintCircuitIds.includes(r.circuit_id) && (
                        <span className="apx8badge apx8badge--ciano">Sprint</span>
                      )}
                      {etapaChallenger(r) && (
                        <span className="apx8badge apx8badge--ouro">Challenger</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default ReviewStep
