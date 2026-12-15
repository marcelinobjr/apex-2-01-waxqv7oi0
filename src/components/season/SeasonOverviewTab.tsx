/**
 * UX-08 — Visão geral da página Temporada (composição DEFINITIVA).
 *
 * Missão exclusivamente de apresentação: NADA aqui muda motor esportivo,
 * contratos, rotas, resultados, persistência ou gates. A Visão geral fica com:
 *  - composição única do próximo GP: ESQUERDA foto + história do circuito
 *    (SeasonCircuitHistoryPanel, ~40%); DIREITA painel técnico do GP
 *    (SeasonNextGpTechPanel, ~60%) e, abaixo, o histórico do GP na carreira
 *    (SeasonGpCareerHistoryTable);
 *  - AÇÕES uma única vez, na região inferior: Entrar no GP (handler original
 *    onOpenWeekend → rota do Fim de Semana), Simular (mecanismo atual, com os
 *    bloqueios de canSimulateEvent) e Ver calendário (abre a aba Calendário);
 *  - recuperação de fim de semana preservada, em faixa compacta: o alerta só
 *    se expande quando há pendência REAL detectada pelo motor (verificação
 *    silenciosa na montagem) — nunca um bloco permanente.
 *
 * O painel antigo SeasonNextGpPanel NÃO é mais renderizado aqui (era a fonte
 * da duplicidade de nome/traçado/sessões/botões); o arquivo permanece no
 * projeto, sem nenhum mecanismo apagado.
 */

import { useMemo } from 'react'
import { CalendarDays, FastForward } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { SeasonRecord, SeasonEventRecord } from '@/services/teamManagement'
import type { CareerRecord } from '@/services/career'
import { circuits } from '@/data/game'
import { getWeekendSessions } from '@/services/calendarService'
import { weekendSimulationService } from '@/services/weekendSimulationService'
import { SeasonCircuitHistoryPanel } from './SeasonCircuitHistoryPanel'
import { SeasonNextGpTechPanel } from './SeasonNextGpTechPanel'
import { SeasonGpCareerHistoryTable } from './SeasonGpCareerHistoryTable'
import { WeekendStateRecoveryPanel } from './WeekendStateRecoveryPanel'
import { getWeekendSessionTrail } from './seasonCalendarModel'

type Season = SeasonRecord
type SeasonEvent = SeasonEventRecord

export interface SeasonOverviewTabProps {
  season: Season
  events: SeasonEvent[]
  /** Etapa ativa/próxima (mesma heurística da SeasonPage). */
  currentEvent: SeasonEvent | null
  /** Contexto da carreira — repassado ao painel de recuperação existente. */
  career: CareerRecord
  /** Handler ORIGINAL: abre a rota do Fim de Semana (Entrar no GP). */
  onOpenWeekend: (ev: SeasonEvent) => void
  /** Handler ORIGINAL: abre a simulação com os bloqueios do motor. */
  onSimulate: (ev: SeasonEvent) => void
  /** Navegação para a aba Calendário (CTA "Ver calendário"). */
  onVerCalendario: () => void
  /** Ação explícita de detalhes do circuito (foto da esquerda). */
  onOpenCircuit: (ev: SeasonEvent) => void
  /** Chamado quando a recuperação de fim de semana repara um estado. */
  onStateRepaired?: () => void
}

/**
 * Item da programação exibida no painel técnico — contrato REAL do painel
 * (SeasonNextGpTechPanel): código, nome, tipo, dia e estado persistido.
 */
interface TechSessionDisplayItem {
  code: string
  name: string
  sessionType: string
  day: string
  state: string
}

/** Linha do histórico do GP na carreira — contrato REAL da tabela. */
interface GpCareerHistoryRow {
  temporada: number
  vencedor: string
  equipeVencedora: string
  autorMelhorVolta: string
  tempoMelhorVolta: string
}

/**
 * Dia canônico de cada sessão do contrato de formato (ordem canônica
 * TL1→…→Corrida preservada): Sexta = TL1/TL2 + qualis de Sprint; Sábado =
 * TL3, Sprint e/ou Q1–Q3; Domingo = Corrida. A sequência EFETIVA vem de
 * sessions_planned/getWeekendSessions (o Race Engine pode variar na Sprint).
 */
const SESSION_DAY_BY_CODE: Record<string, string> = {
  TL1: 'Sexta',
  TL2: 'Sexta',
  TL3: 'Sábado',
  SQ1: 'Sexta',
  SQ2: 'Sexta',
  SQ3: 'Sexta',
  Sprint: 'Sábado',
  Q1: 'Sábado',
  Q2: 'Sábado',
  Q3: 'Sábado',
  Corrida: 'Domingo',
}

/** Ordem fixa das três colunas da programação (item C). */
const WEEKEND_DAYS = ['Sexta', 'Sábado', 'Domingo'] as const
type WeekendDay = (typeof WEEKEND_DAYS)[number]

/** Tempo de volta em formato legível (mm:ss.mmm / ss.mmm) — nada inventado. */
function formatLapTime(timeS: number): string {
  const m = Math.floor(timeS / 60)
  const s = timeS - m * 60
  return m > 0 ? `${m}:${s.toFixed(3).padStart(6, '0')}` : `${s.toFixed(3)}s`
}

export function SeasonOverviewTab({
  season,
  events,
  currentEvent,
  career,
  onOpenWeekend,
  onSimulate,
  onVerCalendario,
  onOpenCircuit,
  onStateRepaired,
}: SeasonOverviewTabProps) {
  /**
   * Programação do fim de semana do painel técnico: contrato do FORMATO REAL
   * da etapa (sessions_planned / getWeekendSessions — na Sprint, a sequência
   * efetiva definida pelo Race Engine) cruzado com o estado PERSISTIDO
   * (getWeekendSessionTrail). Nada fixo, nada inferido.
   */
  const weekendSessions = useMemo<TechSessionDisplayItem[]>(() => {
    if (!currentEvent) return []
    const formato = currentEvent.weekend_format || 'CONVENTIONAL'
    const sessionTrail = getWeekendSessionTrail(currentEvent)
    const stateByCode = new Map(sessionTrail.items.map((item) => [item.code, item.state]))
    const contract =
      currentEvent.sessions_planned && currentEvent.sessions_planned.length > 0
        ? currentEvent.sessions_planned
        : getWeekendSessions(formato)
    return contract.map((s) => ({
      code: s.code,
      name: s.name,
      sessionType: s.sessionType,
      day: SESSION_DAY_BY_CODE[s.code] ?? 'Domingo',
      state: stateByCode.get(s.code) ?? 'pendente',
    }))
  }, [currentEvent])

  /**
   * Item C — programação do fim de semana em TRÊS COLUNAS (Sexta/Sábado/
   * Domingo), a partir do mesmo array derivado do contrato real do formato
   * (sessions_planned/getWeekendSessions) e dos estados persistidos. O dia
   * canônico de cada código continua em SESSION_DAY_BY_CODE.
   */
  const weekendColumns = useMemo<Array<{ day: WeekendDay; sessions: TechSessionDisplayItem[] }>>(
    () =>
      WEEKEND_DAYS.map((day) => ({
        day,
        sessions: weekendSessions.filter((s) => s.day === day),
      })),
    [weekendSessions],
  )

  /**
   * Histórico do GP na carreira: adapta os resultados OFICIAIS homologados
   * (ev.results.homologatedResult — resultAuthorityService) das etapas do
   * MESMO circuito para as linhas da tabela. Nada de resultados provisórios,
   * nada inventado: sem homologação oficial, a edição não entra.
   */
  const gpHistoryRows = useMemo<GpCareerHistoryRow[]>(() => {
    if (!currentEvent) return []
    const rows: GpCareerHistoryRow[] = []
    for (const ev of events) {
      if (ev.circuit_id !== currentEvent.circuit_id) continue
      const hg = ev.results?.homologatedResult
      if (!hg || hg.sessionType !== 'RACE' || hg.status !== 'HOMOLOGATED') continue
      const vencedor = hg.classification.find((c) => c.position === 1)
      rows.push({
        temporada: season.year,
        vencedor: vencedor?.driverName ?? hg.winnerDriverId,
        equipeVencedora: vencedor?.teamName ?? '—',
        autorMelhorVolta: hg.fastestLap?.driverName ?? '—',
        tempoMelhorVolta: hg.fastestLap ? formatLapTime(hg.fastestLap.timeS) : '—',
      })
    }
    return rows
  }, [currentEvent, events, season.year])

  // Estados derivados do motor — os mesmos do hero antigo, sem regra nova.
  const etapaConcluida = currentEvent?.status === 'COMPLETED'
  const etapaEmDisputa = Boolean(
    currentEvent && !etapaConcluida && currentEvent.round === season.current_round,
  )
  const sessionTrail = currentEvent && !etapaConcluida ? getWeekendSessionTrail(currentEvent) : null
  const ctaLabel = sessionTrail?.started ? 'Continuar fim de semana' : 'Entrar no GP'

  const isPartial = useMemo(() => {
    if (!season || !currentEvent) return false
    try {
      return weekendSimulationService.canSimulateEvent(season, currentEvent).isPartial
    } catch {
      return false
    }
  }, [season, currentEvent])

  return (
    <div className="stc-overview space-y-6">
      {/* Composição única do próximo GP: foto+história à esquerda (~40%);
          técnico do GP + histórico na carreira à direita (~60%). Mobile empilha. */}
      {currentEvent && (
        <div className="stc-ov-grid">
          <SeasonCircuitHistoryPanel event={currentEvent} onOpenCircuit={onOpenCircuit} />
          <div className="stc-ov-col-right">
            <SeasonNextGpTechPanel
              event={currentEvent}
              circuit={circuits.find((c) => c.id === currentEvent.circuit_id) ?? null}
              weekendColumns={weekendColumns}
              onOpenCircuit={() => onOpenCircuit(currentEvent)}
            />
            <SeasonGpCareerHistoryTable rows={gpHistoryRows} />
          </div>
        </div>
      )}

      {/* AÇÕES — os três comandos aparecem EXATAMENTE uma vez na Visão geral,
          na região inferior, com os handlers originais da página. */}
      <section className="stc-ov-actions" aria-label="Ações da etapa">
        {currentEvent && etapaEmDisputa ? (
          <>
            <Button
              size="lg"
              className="stc-ov-cta font-bold"
              onClick={() => onOpenWeekend(currentEvent)}
            >
              {ctaLabel}
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="stc-ov-secondary font-bold"
              onClick={() => onSimulate(currentEvent)}
              title={
                isPartial
                  ? 'Simular as sessões restantes e avançar rodada'
                  : 'Simular todas as sessões e avançar rodada'
              }
            >
              <FastForward className="w-4 h-4 mr-1.5" aria-hidden="true" />
              {isPartial ? 'Simular restante' : 'Simular'}
            </Button>
          </>
        ) : currentEvent && etapaConcluida ? (
          <span className="stc-ov-actions-note">
            Etapa oficializada — acompanhe as demais na aba Calendário.
          </span>
        ) : currentEvent ? (
          <span className="stc-ov-actions-note">
            Aguardando a etapa {currentEvent.round - 1} ser oficializada.
          </span>
        ) : (
          <span className="stc-ov-actions-note">Sem etapa ativa nesta temporada.</span>
        )}
        <Button variant="outline" className="stc-ov-secondary font-bold" onClick={onVerCalendario}>
          <CalendarDays className="w-4 h-4 mr-1.5" aria-hidden="true" />
          Ver calendário
        </Button>
      </section>

      {/* Recuperação de fim de semana — mecanismo preservado, com a fonte REAL
          do diagnóstico (events). Faixa compacta: o alerta completo só aparece
          quando há pendência REAL detectada. */}
      <WeekendStateRecoveryPanel
        career={career}
        events={events}
        onStateRepaired={onStateRepaired ?? (() => {})}
        compact
        autoCheck
      />
    </div>
  )
}
