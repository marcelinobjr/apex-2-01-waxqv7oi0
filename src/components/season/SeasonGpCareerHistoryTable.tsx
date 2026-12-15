/**
 * UX-08 — HISTÓRICO DO GP DENTRO DA CARREIRA (quadro inferior da Visão geral).
 * Fonte EXCLUSIVA: resultados oficiais homologados persistidos
 * (SeasonEventRecord.results.homologatedResult — OfficialHomologatedResult do
 * resultAuthorityService). Uma entrada por temporada, ordem cronológica
 * decrescente; vencedor e melhor volta identificados separadamente; nada de
 * histórico real do CSV aqui e nada de resultado provisório.
 */
import { Trophy } from 'lucide-react'
import type { OfficialHomologatedResult } from '@/services/resultAuthorityService'
import type { SeasonEventRecord } from '@/services/teamManagement'

interface SeasonGpCareerHistoryTableProps {
  event: SeasonEventRecord
  /** Todas as etapas da carreira (para varrer edições anteriores do mesmo circuito). */
  allEvents: SeasonEventRecord[]
}

const EMPTY_MESSAGE = 'Nenhuma edição deste GP foi disputada nesta carreira.'

function formatTempo(timeS: number): string {
  const min = Math.floor(timeS / 60)
  const seg = timeS - min * 60
  return `${min}:${seg.toFixed(3).padStart(6, '0')}`
}

export function SeasonGpCareerHistoryTable({ event, allEvents }: SeasonGpCareerHistoryTableProps) {
  // Edições oficiais do MESMO circuito (vínculo por ID estável CIR-XXXX),
  // somente etapas concluídas com resultado oficial homologado.
  const edicoes = allEvents
    .filter(
      (ev) =>
        ev.circuit_id === event.circuit_id &&
        ev.status === 'COMPLETED' &&
        !!ev.results?.homologatedResult,
    )
    .map((ev) => ev.results!.homologatedResult as OfficialHomologatedResult)
    .sort((a, b) => a.round - b.round)
    // No máximo uma entrada por temporada.
    .filter((rec, idx, arr) => arr.findIndex((o) => o.seasonId === rec.seasonId) === idx)

  return (
    <section className="stc-ov-panel stc-ov-historygp" aria-labelledby="stc-ov-histgp-title">
      <header className="stc-ov-panel-head">
        <h2 id="stc-ov-histgp-title" className="stc-ov-panel-title">
          <Trophy className="w-4 h-4 text-cyan-300" aria-hidden="true" />
          Histórico do GP nesta carreira
        </h2>
        <span className="stc-ov-panel-sub">Resultados oficiais homologados</span>
      </header>

      {edicoes.length === 0 ? (
        <p className="stc-ov-histgp-empty">{EMPTY_MESSAGE}</p>
      ) : (
        <div className="stc-ov-histgp-scroll">
          <table className="stc-ov-histgp-table">
            <caption className="sr-only">
              Edições oficiais do {event.track_name} nesta carreira
            </caption>
            <thead>
              <tr>
                <th scope="col">Temporada</th>
                <th scope="col">Etapa</th>
                <th scope="col">Vencedor</th>
                <th scope="col">Equipe</th>
                <th scope="col">Melhor volta</th>
                <th scope="col">Tempo</th>
              </tr>
            </thead>
            <tbody>
              {edicoes.map((ed) => {
                const vencedor = ed.classification.find((c) => c.driverId === ed.winnerDriverId)
                return (
                  <tr key={ed.officialResultId}>
                    <td>{ed.seasonId ?? '—'}</td>
                    <td>E{String(ed.round).padStart(2, '0')}</td>
                    <td>{vencedor?.driverName ?? '—'}</td>
                    <td>{vencedor?.teamName ?? '—'}</td>
                    <td>{ed.fastestLap?.driverName ?? '—'}</td>
                    <td>{ed.fastestLap ? formatTempo(ed.fastestLap.timeS) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
