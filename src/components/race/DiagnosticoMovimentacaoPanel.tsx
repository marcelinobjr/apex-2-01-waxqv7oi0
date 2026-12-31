/**
 * DYN-00B — PAINEL DE DIAGNÓSTICO DA MOVIMENTAÇÃO (dev/preview apenas).
 *
 * Compacto, fora do fluxo esportivo: canto inferior direito, colapsável, com
 * borda ciano. Resumo coletivo + tabela individual (22 carros) + exportação
 * JSON/CSV. Ligar/desligar SEM rebuild: botão no painel, querystring
 * `?diagmov=1` ou `window.__apexDiagMov(true)` no console.
 *
 * Contrato: consome EXCLUSIVAMENTE a API exportada por
 * `src/services/diagnosticoMovimentacao.ts` (estadoDaPorta/aoMudarPorta/
 * diagnosticoAtivo/amostrasColetadas/eventosColetados/exportarJson/
 * exportarCsv/definirAmostragem/iniciarCaptura/pararCaptura/limparCaptura/
 * capturandoAgora/ultimoEstadoDoRelogio). Quando desligado, o componente não
 * renderiza nada — custo zero no layout.
 */

import React, { useEffect, useState } from 'react'
import { Activity, ChevronDown, ChevronUp, Download, Pause, Play, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  AMOSTRAS_POR_SEGUNDO_MAX,
  AMOSTRAS_POR_SEGUNDO_PADRAO,
  LIMITE_MEMORIA_AMOSTRAS,
  LIMITE_MEMORIA_EVENTOS,
  aoMudarPorta,
  amostrasColetadas,
  capturandoAgora,
  definirAmostragem,
  diagnosticoAtivo,
  estadoDaPorta,
  eventosColetados,
  exportarCsv,
  exportarJson,
  iniciarCaptura,
  limparCaptura,
  pararCaptura,
  ultimoEstadoDoRelogio,
  type AmostraDiagnostico,
  type EventoDiagnostico,
  type RegistroPorCarro,
} from '@/services/diagnosticoMovimentacao'

const fmt = (v: number, d = 3) => (Number.isFinite(v) ? v.toFixed(d) : '—')
const fmtS = (v: number) => (Number.isFinite(v) ? `${fmt(v, 3)} s` : '—')

const ROTULO_RELOGIO: Record<string, string> = {
  AVANCANDO: 'AVANÇANDO',
  PARADO: 'PARADO',
  ZERADO: 'ZERADO',
  INDISPONIVEL: 'INDISPONÍVEL',
  DESSINCRONIZADO_DO_FRAME: 'DESSINCRONIZADO DO FRAME',
}

export function DiagnosticoMovimentacaoPanel() {
  const [visivel, setVisivel] = useState(() => diagnosticoAtivo())
  const [aberto, setAberto] = useState(true)
  const [porta, setPorta] = useState(() => estadoDaPorta())
  const [amostras, setAmostras] = useState<AmostraDiagnostico[]>([])
  const [eventos, setEventos] = useState<EventoDiagnostico[]>([])

  useEffect(() => {
    const desativar = aoMudarPorta((ligado) => {
      setVisivel(ligado)
      setPorta(estadoDaPorta())
    })
    return desativar
  }, [])

  // Polling leve (2 Hz) — apenas quando o diagnóstico está ativo; lê os buffers
  // em memória do serviço, nunca o servidor.
  useEffect(() => {
    if (!visivel) return
    const id = window.setInterval(() => {
      setAmostras([...amostrasColetadas()])
      setEventos([...eventosColetados()])
    }, 500)
    return () => window.clearInterval(id)
  }, [visivel])

  if (!visivel || !porta.disponivel) return null

  const ultima = amostras.length > 0 ? amostras[amostras.length - 1] : null
  const carros: RegistroPorCarro[] = ultima?.carros ?? []
  const totalMotor = carros.filter((c) => c.mecanismo === 'MOTOR').length
  const totalFallback = carros.filter((c) => c.mecanismo === 'FALLBACK').length
  const capturando = capturandoAgora()

  const exportar = (formato: 'json' | 'csv') => {
    const texto = formato === 'json' ? exportarJson() : exportarCsv()
    if (!texto) return
    const blob = new Blob([texto], {
      type: formato === 'json' ? 'application/json' : 'text/csv',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `apex-dyn00b-movimentacao-${new Date().toISOString().replace(/[:.]/g, '-')}.${formato}`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const alternarCaptura = () => {
    if (capturando) pararCaptura()
    else iniciarCaptura()
    setAmostras([...amostrasColetadas()])
    setEventos([...eventosColetados()])
  }

  const limpar = () => {
    limparCaptura()
    setAmostras([])
    setEventos([])
  }

  return (
    <aside
      aria-label="Painel de diagnóstico da movimentação"
      className="fixed bottom-2 right-2 z-[9999] w-[560px] max-w-[calc(100vw-1rem)] max-h-[70dvh] rounded-xl border-2 border-cyan-400/70 bg-slate-950/95 text-slate-100 shadow-2xl flex flex-col text-[11px] font-mono"
    >
      <header className="flex items-center gap-2 px-3 py-2 border-b border-cyan-400/30 shrink-0">
        <Activity className="w-3.5 h-3.5 text-cyan-400" aria-hidden />
        <h2 className="text-xs font-bold uppercase tracking-wide text-cyan-300">
          DYN-00B · Diagnóstico da movimentação
        </h2>
        <span className="text-[9px] text-slate-400">
          fonte: {porta.fonte}
          {capturando ? ' · capturando' : ''}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-cyan-200 hover:text-white hover:bg-cyan-500/20"
            onClick={() => setAberto((a) => !a)}
            aria-expanded={aberto}
            aria-label={
              aberto ? 'Recolher detalhes do diagnóstico' : 'Expandir detalhes do diagnóstico'
            }
          >
            {aberto ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-cyan-200 hover:text-white hover:bg-cyan-500/20"
            onClick={() => setVisivel(false)}
            aria-label="Fechar painel de diagnóstico"
          >
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>
      </header>

      {aberto && (
        <div className="overflow-y-auto overscroll-contain">
          <section className="grid grid-cols-2 gap-x-4 gap-y-0.5 px-3 py-2 border-b border-slate-800">
            <span className="text-slate-400">Tempo do motor</span>
            <span className="text-right">{fmtS(ultima?.tempoMotorS ?? NaN)}</span>
            <span className="text-slate-400">Relógio visual (legado)</span>
            <span className="text-right">{fmt(ultima?.visualLapProgress ?? NaN, 4)}</span>
            <span className="text-slate-400">Prova estimada pelo relógio</span>
            <span className="text-right">{fmtS(ultima?.provaEstimadaPeloRelogioS ?? NaN)}</span>
            <span className="text-slate-400">Estado do relógio do motor</span>
            <span className="text-right">
              {ROTULO_RELOGIO[ultimoEstadoDoRelogio()] ?? ultimoEstadoDoRelogio()}
            </span>
            <span className="text-slate-400">Diferença de relógios</span>
            <span
              className={
                ultima && Math.abs(ultima.diferencaRelogiosS) > 5
                  ? 'text-right text-amber-400'
                  : 'text-right'
              }
            >
              {fmtS(ultima?.diferencaRelogiosS ?? NaN)}
            </span>
            <span className="text-slate-400">Velocidade de reprodução</span>
            <span className="text-right">{ultima ? `${ultima.velocidadeReproducao}×` : '—'}</span>
            <span className="text-slate-400">Volta do motor</span>
            <span className="text-right">{ultima?.voltasDoMotor ?? '—'}</span>
            <span className="text-slate-400">Carros MOTOR / FALLBACK</span>
            <span className="text-right">
              <span className="text-emerald-400">{totalMotor}</span> /{' '}
              <span className="text-amber-400">{totalFallback}</span>
            </span>
            <span className="text-slate-400">Coincidentes / inválidos</span>
            <span className="text-right">
              {ultima ? `${ultima.carrosCoincidentes} / ${ultima.estadosInvalidos}` : '—'}
            </span>
            <span className="text-slate-400">Dispersão do grid (distância)</span>
            <span className="text-right">
              {ultima ? `${fmt(ultima.dispersaoGridMetros, 0)} m` : '—'}
            </span>
            <span className="text-slate-400">Fallbacks acumulados</span>
            <span className="text-right text-amber-400">
              {ultima?.ocorrenciasFallbackAcumuladas ?? 0}
            </span>
            <span className="text-slate-400">Amostras / eventos em memória</span>
            <span className="text-right">
              {amostras.length}/{LIMITE_MEMORIA_AMOSTRAS} · {eventos.length}/
              {LIMITE_MEMORIA_EVENTOS}
            </span>
          </section>

          <section className="px-3 py-1.5 border-b border-slate-800 flex flex-wrap gap-1.5 items-center">
            <Button
              size="sm"
              className={`h-6 px-2 text-white text-[10px] ${
                capturando
                  ? 'bg-amber-600 hover:bg-amber-500'
                  : 'bg-emerald-600 hover:bg-emerald-500'
              }`}
              onClick={alternarCaptura}
              aria-label={capturando ? 'Parar captura de amostras' : 'Iniciar captura de amostras'}
            >
              {capturando ? (
                <>
                  <Pause className="w-3 h-3 mr-1" /> Parar captura
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 mr-1" /> Iniciar captura
                </>
              )}
            </Button>
            <Button
              size="sm"
              className="h-6 px-2 bg-slate-700 hover:bg-slate-600 text-white text-[10px]"
              onClick={limpar}
              aria-label="Limpar amostras e eventos coletados"
            >
              <Trash2 className="w-3 h-3 mr-1" /> Limpar
            </Button>
            <Button
              size="sm"
              className="h-6 px-2 bg-cyan-700 hover:bg-cyan-600 text-white text-[10px]"
              onClick={() => exportar('json')}
              disabled={amostras.length === 0}
              aria-label="Exportar captura em JSON"
            >
              <Download className="w-3 h-3 mr-1" /> JSON
            </Button>
            <Button
              size="sm"
              className="h-6 px-2 bg-cyan-700 hover:bg-cyan-600 text-white text-[10px] mr-auto"
              onClick={() => exportar('csv')}
              disabled={amostras.length === 0}
              aria-label="Exportar captura em CSV"
            >
              <Download className="w-3 h-3 mr-1" /> CSV
            </Button>
            <label className="flex items-center gap-1 text-[10px] text-slate-300">
              Taxa
              <select
                className="bg-slate-800 border border-slate-700 rounded px-1 py-0.5 text-[10px]"
                defaultValue={AMOSTRAS_POR_SEGUNDO_PADRAO}
                onChange={(e) => {
                  definirAmostragem(Number(e.target.value))
                }}
                aria-label="Taxa de amostragem (amostras por segundo)"
              >
                {Array.from(
                  { length: AMOSTRAS_POR_SEGUNDO_MAX - AMOSTRAS_POR_SEGUNDO_PADRAO + 1 },
                  (_, i) => AMOSTRAS_POR_SEGUNDO_PADRAO + i,
                ).map((h) => (
                  <option key={h} value={h}>
                    {h} Hz
                  </option>
                ))}
              </select>
            </label>
          </section>

          <div className="overflow-x-auto">
            <table className="w-full text-[10px] border-collapse">
              <thead>
                <tr className="text-cyan-300 border-b border-slate-700 text-left">
                  <th scope="col" className="px-2 py-1">
                    Piloto
                  </th>
                  <th scope="col" className="px-2 py-1">
                    Pos. larg.
                  </th>
                  <th scope="col" className="px-2 py-1">
                    Volta
                  </th>
                  <th scope="col" className="px-2 py-1">
                    T. volta
                  </th>
                  <th scope="col" className="px-2 py-1">
                    Gap inicial
                  </th>
                  <th scope="col" className="px-2 py-1">
                    Gap atual
                  </th>
                  <th scope="col" className="px-2 py-1">
                    Dist. acum.
                  </th>
                  <th scope="col" className="px-2 py-1">
                    Fração
                  </th>
                  <th scope="col" className="px-2 py-1">
                    Modo
                  </th>
                </tr>
              </thead>
              <tbody>
                {carros.map((c) => (
                  <tr
                    key={c.driverId}
                    className={c.mecanismo === 'FALLBACK' ? 'bg-amber-900/20' : ''}
                  >
                    <td className="px-2 py-0.5 whitespace-nowrap">
                      <span
                        className="inline-block w-2 h-2 rounded-full mr-1 align-middle"
                        style={{ backgroundColor: c.equipe }}
                        aria-hidden
                      />
                      {c.driverId.slice(0, 12)}
                    </td>
                    <td className="px-2 py-0.5 text-right">{c.posicaoLargada}</td>
                    <td className="px-2 py-0.5 text-right">{c.voltaIndividual || '—'}</td>
                    <td className="px-2 py-0.5 text-right">{fmt(c.tempoVoltaIndividualS)}</td>
                    {/* H1: gap inicial SEMPRE fora do acumulado — exibido em cinza */}
                    <td
                      className="text-right text-slate-500"
                      title="gap inicial descartado pelo acumulado (H1)"
                    >
                      {fmt(c.gapInicialGridS, 2)}
                    </td>
                    <td className="px-2 py-0.5 text-right">{fmt(c.gapEsportivoAtualS, 2)}</td>
                    <td className="px-2 py-0.5 text-right">{fmt(c.distanciaAcumuladaM, 0)}</td>
                    <td className="px-2 py-0.5 text-right">{fmt(c.fracaoRecebidaDoMotor, 3)}</td>
                    <td
                      className={c.mecanismo === 'MOTOR' ? 'text-emerald-400' : 'text-amber-400'}
                      title={c.motivoFallback || 'posição vinda do estado do tempo do motor'}
                    >
                      {c.mecanismo}
                    </td>
                  </tr>
                ))}
                {carros.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-2 py-2 text-center text-slate-500">
                      Sem observação ainda — aguardando o próximo ciclo do mapa (diagnóstico{' '}
                      {visivel ? 'ligado' : 'desligado'}).
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <section
            className="px-3 py-1.5 border-t border-slate-800"
            aria-label="Eventos registrados"
          >
            <h3 className="text-[10px] font-bold uppercase text-slate-300 mb-1">
              Eventos ({eventos.length})
            </h3>
            {eventos.length === 0 ? (
              <p className="text-[10px] text-slate-500">Nenhum evento registrado.</p>
            ) : (
              <ul className="space-y-0.5 max-h-28 overflow-y-auto">
                {[...eventos]
                  .reverse()
                  .slice(0, 12)
                  .map((ev, i) => (
                    <li key={`${ev.instanteMs}-${i}`} className="text-[10px] text-slate-300">
                      <span className="text-cyan-400">{ev.tipo}</span> · {ev.detalhe}
                    </li>
                  ))}
              </ul>
            )}
          </section>

          <p className="px-3 py-1.5 text-[9px] text-slate-500 border-t border-slate-800">
            Leitura só. Não interfere nos estados esportivos. Amostragem 5–10/s, limites em memória:{' '}
            {LIMITE_MEMORIA_AMOSTRAS} amostras, {LIMITE_MEMORIA_EVENTOS} eventos.
          </p>
        </div>
      )}
    </aside>
  )
}
