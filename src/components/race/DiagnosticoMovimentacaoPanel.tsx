/**
 * DYN-00B — PAINEL DE DIAGNÓSTICO DA MOVIMENTAÇÃO (dev/preview apenas).
 *
 * DYN-00B.2c (31/12/2026) — adequado à API interna 0.0.3 do serviço.
 *
 * Compacto, fora do fluxo esportivo: canto inferior direito, colapsável, com
 * borda ciano. Oculto por padrão: só aparece quando a porta está ligada
 * (`?diagmov=1`, F10 ou `window.__apexDiagMov(true)`), e SOMENTE em dev/preview.
 *
 * REGRAS:
 *   - Não bloqueia os controles da corrida (pointer-events só no próprio painel).
 *   - Abrir o painel NÃO inicia captura. Captura é sempre por clique.
 *   - Informação ausente aparece como `—` (nunca 0 inventado).
 *   - Nenhum indicador além dos previstos na DYN-00B.2c.
 *
 * Contrato: consome EXCLUSIVAMENTE `src/services/diagnosticoMovimentacao.ts`.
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

/** Traço para INDISPONÍVEL. `null` nunca vira `0`. */
const TRACO = '—'

const num = (v: number | null | undefined, casas = 3): string =>
  v === null || v === undefined || !Number.isFinite(v) ? TRACO : Number(v).toFixed(casas)

const seg = (v: number | null | undefined, casas = 3): string =>
  v === null || v === undefined || !Number.isFinite(v) ? TRACO : `${Number(v).toFixed(casas)} s`

const ms = (v: number | null | undefined, casas = 1): string =>
  v === null || v === undefined || !Number.isFinite(v) ? TRACO : `${Number(v).toFixed(casas)} ms`

const ROTULO_RELOGIO: Record<string, string> = {
  AVANCANDO: 'AVANÇANDO',
  PARADO: 'PARADO',
  ZERADO: 'ZERADO',
  INDISPONIVEL: 'INDISPONÍVEL',
  DESSINCRONIZADO_DO_FRAME: 'DESSINCRONIZADO DO FRAME',
}

const ROTULO_SELECAO: Record<string, string> = {
  INDICE_DE_VOLTA: 'índice de volta',
  INDISPONIVEL: 'indisponível',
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

  // Polling leve (2 Hz) — apenas quando o painel está visível; lê os buffers em
  // memória do serviço, nunca o servidor.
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
      data-dyn00b-painel="1"
      className="fixed bottom-2 right-2 z-[9999] w-[720px] max-w-[calc(100vw-1rem)] max-h-[70dvh] rounded-xl border-2 border-cyan-400/70 bg-slate-950/95 text-slate-100 shadow-2xl flex flex-col text-[11px] font-mono pointer-events-auto"
    >
      <header className="flex items-center gap-2 px-3 py-2 border-b border-cyan-400/30 shrink-0">
        <Activity className="w-3.5 h-3.5 text-cyan-400" aria-hidden />
        <h2 className="text-xs font-bold uppercase tracking-wide text-cyan-300">
          DYN-00B · Diagnóstico da movimentação
        </h2>
        <span className="text-[9px] text-slate-400">
          fonte: {porta.fonte}
          {capturando ? ' · capturando' : ' · parado'}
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
          {/* ---------------- RESUMO (DYN-00B.2c) ---------------- */}
          <section className="grid grid-cols-2 gap-x-4 gap-y-0.5 px-3 py-2 border-b border-slate-800">
            <span className="text-slate-400">Motor ativo</span>
            <span className="text-right">{ultima ? (ultima.pausado ? 'Não' : 'Sim') : TRACO}</span>

            <span className="text-slate-400">Volta atual</span>
            <span className="text-right">
              {ultima ? `${num(ultima.voltaAtual, 2)} / ${num(ultima.voltasTotais, 0)}` : TRACO}
            </span>

            <span className="text-slate-400">Tempo simulado do motor</span>
            <span className="text-right">{seg(ultima?.tempoMotorS)}</span>

            <span className="text-slate-400">Volta do frame esportivo</span>
            <span className="text-right">{num(ultima?.lapDoFrameEsportivo, 0)}</span>

            <span className="text-slate-400">Tempo simulado da seleção do frame</span>
            <span className="text-right">{seg(ultima?.tempoSimuladoDaSelecaoFrameS)}</span>

            <span className="text-slate-400">Método de seleção do frame</span>
            <span className="text-right">
              {ultima
                ? (ROTULO_SELECAO[ultima.selecaoDoFramePor] ?? ultima.selecaoDoFramePor)
                : TRACO}
            </span>

            <span className="text-slate-400">Tempo simulado das posições</span>
            <span className="text-right">{seg(ultima?.tempoSimuladoDasPosicoesS)}</span>

            <span className="text-slate-400">Latência de exibição</span>
            <span className="text-right">{ms(ultima?.latenciaExibicaoMs)}</span>

            <span className="text-slate-400">Velocidade de reprodução</span>
            <span className="text-right">{ultima ? `${ultima.velocidadeReproducao}×` : TRACO}</span>

            <span className="text-slate-400">Carros em MOTOR</span>
            <span className="text-right text-emerald-400">
              {ultima ? ultima.carrosMotor : TRACO}
            </span>

            <span className="text-slate-400">Carros em FALLBACK</span>
            <span className="text-right text-amber-400">
              {ultima ? ultima.carrosFallback : TRACO}
            </span>

            <span className="text-slate-400">Carros com dados individuais válidos</span>
            <span className="text-right">
              {ultima ? ultima.carrosComTempoIndividual : TRACO}
              {ultima && ultima.carrosSemTempoIndividual > 0 ? (
                <span className="text-slate-500"> (sem: {ultima.carrosSemTempoIndividual})</span>
              ) : null}
            </span>

            <span className="text-slate-400">Estado do relógio do motor</span>
            <span className="text-right">
              {ROTULO_RELOGIO[ultimoEstadoDoRelogio()] ?? ultimoEstadoDoRelogio()}
            </span>

            <span className="text-slate-400">Amostras / eventos em memória</span>
            <span className="text-right">
              {amostras.length}/{LIMITE_MEMORIA_AMOSTRAS} · {eventos.length}/
              {LIMITE_MEMORIA_EVENTOS}
            </span>
          </section>

          {/* ---------------- CONTROLES ---------------- */}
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

          {/* ---------------- TABELA INDIVIDUAL ---------------- */}
          <div className="overflow-x-auto">
            <table className="w-full text-[10px] border-collapse">
              <thead>
                <tr className="text-cyan-300 border-b border-slate-700 text-left">
                  <th scope="col" className="px-2 py-1">
                    Piloto
                  </th>
                  <th scope="col" className="px-2 py-1">
                    Pos.
                  </th>
                  <th scope="col" className="px-2 py-1">
                    Volta
                  </th>
                  <th scope="col" className="px-2 py-1">
                    Gap ini.
                  </th>
                  <th scope="col" className="px-2 py-1">
                    Gap atual
                  </th>
                  <th scope="col" className="px-2 py-1">
                    T. volta
                  </th>
                  <th scope="col" className="px-2 py-1">
                    T. acum.
                  </th>
                  <th scope="col" className="px-2 py-1">
                    Progressão
                  </th>
                  <th scope="col" className="px-2 py-1">
                    Fr. calc.
                  </th>
                  <th scope="col" className="px-2 py-1">
                    Fr. render.
                  </th>
                  <th scope="col" className="px-2 py-1">
                    Modo
                  </th>
                  <th scope="col" className="px-2 py-1">
                    Motivo do fallback
                  </th>
                </tr>
              </thead>
              <tbody>
                {carros.map((c) => (
                  <tr
                    key={c.driverId}
                    className={c.mecanismo === 'FALLBACK' ? 'bg-amber-900/20' : undefined}
                  >
                    <td className="px-2 py-0.5 whitespace-nowrap">
                      <span
                        className="inline-block w-2 h-2 rounded-full mr-1 align-middle"
                        style={{ backgroundColor: c.equipe }}
                        aria-hidden
                      />
                      {c.driverId.slice(0, 14)}
                    </td>
                    <td className="px-2 py-0.5 text-right">{num(c.posicaoEsportiva, 0)}</td>
                    <td className="px-2 py-0.5 text-right">{num(c.voltaIndividual, 0)}</td>
                    {/* H1: gap inicial fora do acumulado — exibido em cinza */}
                    <td
                      className="px-2 py-0.5 text-right text-slate-500"
                      title={`origem: ${c.gapInicialOrigem} · não entra no cálculo (H1)`}
                    >
                      {num(c.gapInicialGridS, 2)}
                    </td>
                    <td className="px-2 py-0.5 text-right">{num(c.gapEsportivoAtualS, 2)}</td>
                    <td className="px-2 py-0.5 text-right">{num(c.tempoIndividualDaVoltaS, 3)}</td>
                    <td className="px-2 py-0.5 text-right">{num(c.tempoAcumuladoS, 1)}</td>
                    <td className="px-2 py-0.5 text-right">
                      {num(c.progressaoAcumuladaVoltas, 2)} v · {num(c.progressaoAcumuladaM, 0)} m
                    </td>
                    <td className="px-2 py-0.5 text-right">{num(c.fracaoCalculada, 3)}</td>
                    <td className="px-2 py-0.5 text-right">{num(c.fracaoRenderizada, 3)}</td>
                    <td
                      className={
                        c.mecanismo === 'MOTOR'
                          ? 'px-2 py-0.5 text-emerald-400'
                          : 'px-2 py-0.5 text-amber-400'
                      }
                    >
                      {c.mecanismo}
                    </td>
                    <td
                      className="px-2 py-0.5 text-slate-400 max-w-[180px] truncate"
                      title={c.motivoFallback || undefined}
                    >
                      {c.motivoFallback || TRACO}
                    </td>
                  </tr>
                ))}
                {carros.length === 0 && (
                  <tr>
                    <td colSpan={12} className="px-2 py-2 text-center text-slate-500">
                      Sem amostra ainda. Clique em <b>Iniciar captura</b> para coletar — abrir o
                      painel não inicia captura.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* ---------------- EVENTOS ---------------- */}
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
            Leitura só. Não interfere nos estados esportivos. F10 liga/desliga · ?diagmov=1 ativa ·
            limites em memória: {LIMITE_MEMORIA_AMOSTRAS} amostras, {LIMITE_MEMORIA_EVENTOS}{' '}
            eventos.
          </p>
        </div>
      )}
    </aside>
  )
}
