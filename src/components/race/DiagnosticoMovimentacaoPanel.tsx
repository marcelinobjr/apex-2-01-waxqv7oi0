/**
 * DYN-00B — PAINEL DE DIAGNÓSTICO DA MOVIMENTAÇÃO (dev/preview apenas).
 *
 * Compacto, fora do fluxo esportivo: canto inferior direito, colapsável, com
 * borda ciano. Resumo coletivo + tabela individual (22 carros) + exportação.
 * Ligar/desligar SEM rebuild: botão no painel, `apexDiag.enable()` no console
 * ou querystring `?diag=1` (a página já consome o estado no primeiro render).
 *
 * Quando desligado, o componente não renderiza nada — custo zero no layout.
 */

import React, { useEffect, useState } from 'react'
import { Activity, ChevronDown, ChevronUp, Download, Pause, Play, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  diagnostico,
  diagnosticoAtivo,
  assinarEstado,
  lerUltimaObservacaoMapa,
  lerRelogioAoVivo,
  type EstadoDiagnostico,
  type ObservacaoMapa,
} from '@/services/diagnosticoMovimentacao'

const fmt = (v: number | undefined, d = 3) =>
  v === undefined || v === null || !Number.isFinite(v) ? '—' : v.toFixed(d)
const fmtS = (v: number | undefined) => (v === undefined ? '—' : `${fmt(v, 3)} s`)

function RotuloRelogio(e: EstadoDiagnostico['motor']) {
  if (!e.disponivel) return 'INDISPONÍVEL'
  if (e.zerado) return 'ZERADO'
  if (e.dessincronizadoDoFrame) return 'DESSINCRONIZADO'
  if (e.parado) return 'PARADO'
  return 'AVANÇANDO'
}

export function DiagnosticoMovimentacaoPanel() {
  const [visivel, setVisivel] = useState(() => diagnosticoAtivo())
  const [aberto, setAberto] = useState(true)
  const [estado, setEstado] = useState<EstadoDiagnostico>(() => diagnostico.obterEstado())
  const [observacao, setObservacao] = useState<ObservacaoMapa | null>(() =>
    lerUltimaObservacaoMapa(),
  )

  useEffect(() => {
    const desativar = assinarEstado((s) => {
      setEstado(s)
      setVisivel(s.ativo)
    })
    return desativar
  }, [])

  useEffect(() => {
    if (!estado.ativo) return
    const id = window.setInterval(() => {
      setObservacao(lerUltimaObservacaoMapa())
    }, 500)
    return () => window.clearInterval(id)
  }, [estado.ativo])

  if (!visivel || !estado.ambientePermitido) return null

  const obs = observacao
  const rel = lerRelogioAoVivo()
  const carros = obs?.carros || []

  const exportar = (formato: 'json' | 'csv') => {
    const texto = formato === 'json' ? diagnostico.exportarJson() : diagnostico.exportarCsv()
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

  const totalMotor = carros.filter((c) => c.mecanismo === 'MOTOR').length
  const totalFallback = carros.filter((c) => c.mecanismo === 'FALLBACK').length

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
            onClick={() => diagnostico.desativar()}
            aria-label="Desativar diagnóstico e fechar painel"
          >
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>
      </header>

      {aberto && (
        <div className="overflow-y-auto overscroll-contain">
          <section className="grid grid-cols-2 gap-x-4 gap-y-0.5 px-3 py-2 border-b border-slate-800">
            <span className="text-slate-400">Rota</span>
            <span className="text-right">{estado.rota || '—'}</span>
            <span className="text-slate-400">Motor de simulação</span>
            <span className="text-right">{obs?.motorAtivo || '—'}</span>
            <span className="text-slate-400">Volta</span>
            <span className="text-right">
              {obs?.voltaAtual !== undefined ? Math.floor(obs.voltaAtual) : '—'} /{' '}
              {obs?.totalVoltas ?? '—'}
            </span>
            <span className="text-slate-400">Tempo do motor</span>
            <span className="text-right">{fmtS(rel?.tempoMotorS)}</span>
            <span className="text-slate-400">Tempo do renderizador</span>
            <span className="text-right">{fmtS(rel?.tempoRenderizadorS)}</span>
            <span className="text-slate-400">Diferença de relógios</span>
            <span
              className={
                rel && Math.abs(rel.diferencaRelogiosS) > 5 ? 'text-amber-400' : 'text-right'
              }
            >
              {fmtS(rel?.diferencaRelogiosS)} · {rel ? RotuloRelogio(rel.motor) : '—'}
            </span>
            <span className="text-slate-400">Velocidade de reprodução</span>
            <span className="text-right">{rel?.fatorReproducao ?? '—'}×</span>
            <span className="text-slate-400">Carros MOTOR</span>
            <span className="text-right text-emerald-400">{totalMotor}</span>
            <span className="text-slate-400">Carros FALLBACK</span>
            <span className="text-right text-amber-400">{totalFallback}</span>
            <span className="text-slate-400">Coincidentes / inválidos</span>
            <span className="text-right">
              {obs?.carrosCoincidentes ?? '—'} / {obs?.estadosInvalidos ?? '—'}
            </span>
            <span className="text-slate-400">Frequência</span>
            <span className="text-right">
              {obs?.frequenciaHz !== undefined ? `${obs.frequenciaHz.toFixed(1)} Hz` : '—'}
            </span>
            <span className="text-slate-400">Amostras capturadas</span>
            <span className="text-right">
              {estado.amostras} · {estado.taxaAmostragemHz} Hz · {estado.bytes} bytes
            </span>
          </section>

          <section className="px-3 py-1.5 border-b border-slate-800 flex flex-wrap gap-1.5">
            {!estado.capturando ? (
              <Button
                size="sm"
                className="h-6 px-2 bg-emerald-600 hover:bg-emerald-500 text-white text-[10px]"
                onClick={() => diagnostico.iniciarCaptura()}
              >
                <Play className="w-3 h-3 mr-1" /> Iniciar captura
              </Button>
            ) : (
              <Button
                size="sm"
                className="h-6 px-2 bg-amber-600 hover:bg-amber-500 text-white text-[10px]"
                onClick={() => diagnostico.pararCaptura()}
              >
                <Pause className="w-3 h-3 mr-1" /> Parar captura
              </Button>
            )}
            <Button
              size="sm"
              className="h-6 px-2 bg-slate-700 hover:bg-slate-600 text-white text-[10px]"
              onClick={() => diagnostico.limparCaptura()}
            >
              <Trash2 className="w-3 h-3 mr-1" /> Limpar
            </Button>
            <Button
              size="sm"
              className="h-6 px-2 bg-cyan-700 hover:bg-cyan-600 text-white text-[10px]"
              onClick={() => exportar('json')}
              disabled={!estado.amostras}
              aria-label="Exportar captura em JSON"
            >
              <Download className="w-3 h-3 mr-1" /> JSON
            </Button>
            <Button
              size="sm"
              className="h-6 px-2 bg-cyan-700 hover:bg-cyan-600 text-white text-[10px] mr-auto"
              onClick={() => exportar('csv')}
              disabled={!estado.amostras}
              aria-label="Exportar captura em CSV"
            >
              <Download className="w-3 h-3 mr-1" /> CSV
            </Button>
            <label className="flex items-center gap-1 text-[10px] text-slate-300">
              Taxa
              <select
                className="bg-slate-800 border border-slate-700 rounded px-1 py-0.5 text-[10px]"
                value={estado.taxaAmostragemHz}
                onChange={(e) => diagnostico.definirTaxaAmostragemHz(Number(e.target.value))}
                aria-label="Taxa de amostragem (amostras por segundo)"
              >
                {[5, 6, 7, 8, 9, 10].map((h) => (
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
                    Pos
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
                    Fração rend.
                  </th>
                  <th scope="col" className="px-2 py-1">
                    Modo
                  </th>
                </tr>
              </thead>
              <tbody>
                {carros.map((c) => {
                  const gapInicialParticipa = c.mecanismo === 'MOTOR' && c.gapInicialGridS !== 0
                  return (
                    <tr
                      key={c.driverId}
                      className={
                        c.destaque
                          ? 'bg-cyan-900/50'
                          : c.mecanismo === 'FALLBACK'
                            ? 'bg-amber-900/20'
                            : ''
                      }
                    >
                      <td className="px-2 py-0.5 whitespace-nowrap">
                        <span
                          className="inline-block w-2 h-2 rounded-full mr-1 align-middle"
                          style={{ backgroundColor: c.equipe }}
                          aria-hidden
                        />
                        {c.driverId.slice(0, 12)}
                      </td>
                      <td className="px-2 py-0.5 text-right">
                        {c.posicaoLargada}→{c.posicaoAtual}
                      </td>
                      <td className="px-2 py-0.5 text-right">{c.voltaIndividual || '—'}</td>
                      <td className="px-2 py-0.5 text-right">{fmt(c.tempoVoltaIndividualS)}</td>
                      <td
                        className={
                          gapInicialParticipa
                            ? 'text-right text-amber-300'
                            : 'text-right text-slate-500'
                        }
                        title={
                          gapInicialParticipa
                            ? 'gap inicial presente (mas fora do acumulado: ver H1)'
                            : 'gap inicial descartado pelo acumulado (H1)'
                        }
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
                  )
                })}
                {carros.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-2 py-2 text-center text-slate-500">
                      Sem observação ainda — aguardando o próximo ciclo do mapa.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <p className="px-3 py-1.5 text-[9px] text-slate-500 border-t border-slate-800">
            Leitura só. Não interfere nos estados esportivos. Destacados: 3 carros comparados
            simultaneamente.
          </p>
        </div>
      )}
    </aside>
  )
}
