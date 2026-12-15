/**
 * UX-08 — HISTÓRICO DO GP DENTRO DA CARREIRA (quadro inferior da Visão geral).
 * Fonte EXCLUSIVA: resultados oficiais homologados persistidos
 * (resultAuthorityService → SeasonEventRecord.results.official).
 * Uma entrada por temporada oficializada, ordem cronológica decrescente;
 * melhor volta identificada separadamente do vencedor; nada de histórico real
 * do CSV aqui e nada de resultados provisórios.
 */
import { Trophy } from 'lucide-react'
import {
  listOfficialRaceResultsForCircuit,
  type OfficialRaceResultRecord,
} from '@/services/resultAuthorityService'
import type { SeasonEventRecord } from '@/services/teamManagement'

interface SeasonGpCareerHistoryTableProps {
  event: SeasonEventRecord
  /** Todas as etapas da carreira (para varrer edições anteriores do mesmo circuito). */
  allEvents: SeasonEventRecord[]
}

const EMPTY_MESSAGE = 'Nenhuma edição deste GP foi disputada nesta carreira.'

export function SeasonGpCareerHistoryTable({ event, allEvents }: SeasonGpCareerHistoryTableProps) {
  // Edições oficiais do MESMO circuito (vínculo por ID estável CIR-XXXX),
  // somente etapas concluídas com resultado oficial homologado.
  const edicoes: OfficialRaceResultRecord[] = allEvents
    .filter((ev) => ev.circuit_id === event.circuit_id && ev.status === 'COMPLETED')
    .sort((a, b) => b.round - a.round)
    .flatMap((ev) => {
      const r = listOfficialRaceResultsForCircuit(ev)
      return r ? [r] : []
    })
    // No máximo uma entrada por temporada: a última oficialização da etapa naquela temporada.
    .filter((rec, idx, arr) => arr.findIndex((o) => o.season === rec.season) === idx)
    .sort((a, b) => b.season - a.season)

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
                <th scope="col">Vencedor</th>
                <th scope="col">Equipe</th>
                <th scope="col">Melhor volta</th>
                <th scope="col">Tempo</th>
              </tr>
            </thead>
            <tbody>
              {edicoes.map((ed) => (
                <tr key={`${ed.season}-${ed.round}`}>
                  <td>{ed.season}</td>
                  <td>{ed.vencedorNome}</td>
                  <td>{ed.equipeVencedoraNome}</td>
                  <td>{ed.melhorVoltaNome}</td>
                  <td>{ed.melhorVoltaTempo}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
