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
import type { CareerRecord, CareerReceiptRecord, CareerStateRecord } from '@/services/career'
import { circuits } from '@/data/game'
import { getWeekendSessions } from '@/services/calendarService'
import { weekendSimulationService } from '@/services/weekendSimulationService'
import { SeasonCircuitHistoryPanel } from './SeasonCircuitHistoryPanel'
import { SeasonNextGpTechPanel, type WeekendSessionDisplayItem } from './SeasonNextGpTechPanel'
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
  careerState?: CareerStateRecord | null
  receipts?: Array<CareerReceiptRecord | Record<string, unknown>>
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

const SESSION_STATE_LABEL: Record<string, string> = {
  concluida: 'Concluída',
  em_andamento: 'Em andamento',
  pendente: 'Pendente',
}

/**
 * Dia canônico de cada sessão do contrato de formato (ordem canônica
 * TL1→…→Corrida preservada): Sexta = treinos + qualis de Sprint; Sábado =
 * Sprint e/ou Q1–Q3; Domingo = Corrida. A sequência EFETIVA vem de
 * sessions_planned/getWeekendSessions (o Race Engine pode variar na Sprint).
 */
const SESSION_DAY_BY_CODE: Record<string, string> = {
  TL1: 'Sexta',
  TL2: 'Sexta',
  TL3: 'Sexta',
  SQ1: 'Sexta',
  SQ2: 'Sexta',
  SQ3: 'Sexta',
  Sprint: 'Sábado',
  Q1: 'Sábado',
  Q2: 'Sábado',
  Q3: 'Sábado',
  Corrida: 'Domingo',
}

const WEATHER_CONDITION_LABEL: Record<string, string> = {
  SECO: 'Seco',
  CHUVA_LEVE: 'Chuva leve',
  CHUVA_FORTE: 'Chuva forte',
  NUBLADO: 'Nublado',
}

export function SeasonOverviewTab({
  season,
  events,
  currentEvent,
  career,
  careerState,
  receipts,
  onOpenWeekend,
  onSimulate,
  onVerCalendario,
  onOpenCircuit,
  onStateRepaired,
}: SeasonOverviewTabProps) {
  /**
   * Programação do fim de semana do painel técnico: contrato do FORMATO REAL
   * da etapa (getWeekendSessions / sessions_planned — na Sprint, a sequência
   * efetiva definida pelo Race Engine) cruzado com o estado PERSISTIDO
   * (getWeekendSessionTrail). Nada fixo, nada inferido.
   */
  const weekendSessions = useMemo<WeekendSessionDisplayItem[]>(() => {
    if (!currentEvent) return []
    const formato = currentEvent.weekend_format || 'CONVENTIONAL'
    const sessionTrail = getWeekendSessionTrail(currentEvent)
    const stateByCode = new Map(sessionTrail.items.map((item) => [item.code, item.state]))
    return getWeekendSessions(formato).map((s) => {
      const estado = stateByCode.get(s.code) ?? 'pendente'
      return {
        dia: SESSION_DAY_BY_CODE[s.code] ?? 'Domingo',
        sessao: s.name,
        estado,
        estadoLabel: SESSION_STATE_LABEL[estado] ?? estado,
      }
    })
  }, [currentEvent])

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
              etapaAtual={currentEvent.round}
              etapasTotais={events.length}
              formatoLabel={currentEvent.weekend_format === 'SPRINT' ? 'Sprint' : 'Convencional'}
              isSprint={currentEvent.weekend_format === 'SPRINT'}
              sessions={weekendSessions}
              temperaturaLabel={
                currentEvent.weather?.trackTempC != null
                  ? `Pista ${currentEvent.weather.trackTempC} °C`
                  : null
              }
              chuvaProbLabel={
                // Probabilidade canônica EXCLUSIVA do catálogo do circuito
                // (Circuit.rain_probability) — nunca derivada de condition
                // (SECO/CHUVA_LEVE não viram porcentagem).
                (() => {
                  const circ = circuits.find((c) => c.id === currentEvent.circuit_id)
                  return typeof circ?.rain_probability === 'number'
                    ? `${Math.round(circ.rain_probability)}% de chance de chuva`
                    : null
                })()
              }
              chuvaCondicaoLabel={
                currentEvent.weather?.condition
                  ? (WEATHER_CONDITION_LABEL[currentEvent.weather.condition] ??
                    currentEvent.weather.condition)
                  : null
              }
            />
            <SeasonGpCareerHistoryTable event={currentEvent} allEvents={events} />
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

      {/* Recuperação de fim de semana — mecanismo preservado. Faixa compacta:
          o alerta completo só aparece quando há pendência REAL detectada. */}
      <WeekendStateRecoveryPanel
        career={career}
        onStateRepaired={onStateRepaired}
        compact
        autoCheck
      />
    </div>
  )
}
