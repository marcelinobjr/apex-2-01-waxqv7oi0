// src/components/race/RaceLiveErrorBoundary.tsx
// COMMISSIONER-01 / RACE-LIVE-ERR-01 (v0.0.794) — proteção de render do painel
// de corrida ao vivo (/temporada/corrida-live/:eventId e alias /corrida-live/:eventId).
//
// A tela preta confirmada no celular acontece porque qualquer throw durante o
// RENDER do RaceLivePage (initializer do estado interativo, memos, mapeamento do
// grid) derruba a árvore inteira do React — a rota não tinha limite de erro.
// Este boundary captura erros de render DA PÁGINA LIVE: o resto do APEX (Layout,
// navegação, sidebar) continua de pé e o usuário vê uma mensagem legível com
// opções de voltar/recarregar. O erro técnico (mensagem + stack de componentes)
// fica registrado no console para diagnóstico. NUNCA oculta nem simula dados de
// corrida — se houve falha de render, a página live não é mostrada.

import { Component, type ErrorInfo, type ReactNode } from 'react'
import { RotateCcw, Home, ShieldAlert } from 'lucide-react'

interface Props {
  children: ReactNode
}

interface State {
  erro: Error | null
  info: ErrorInfo | null
}

export class RaceLiveErrorBoundary extends Component<Props, State> {
  state: State = { erro: null, info: null }

  static getDerivedStateFromError(erro: Error): Partial<State> {
    return { erro }
  }

  componentDidCatch(erro: Error, info: ErrorInfo) {
    // Info técnica para diagnóstico — NÃO oculta o erro original (console).
    // eslint-disable-next-line no-console
    console.error('[RaceLive] falha de render capturada:', erro, info.componentStack)
    this.setState({ info })

    // ------------------------------------------------------------------
    // RACE-ERR-REPORT-01 (22/11/2026) — O ERRO VAI PARA O SERVIDOR.
    //
    // POR QUE: o dono viu esta tela no celular e eu não tinha como ler a
    // mensagem — ela só existia no console do aparelho dele, atrás de
    // "Detalhes técnicos". Sem a mensagem, diagnosticar vira adivinhação, e
    // eu já gastei três rodadas de correção errada por falta de dado.
    //
    // Agora toda falha de render do painel da corrida é enviada para
    // `/backend/v1/telemetry/client-error` e aparece no log do servidor,
    // com mensagem, pilha de componentes e o endereço da página. O jogador
    // não vê nada diferente; eu passo a ver o erro real.
    //
    // Falha aqui NUNCA pode quebrar a tela de erro: tudo dentro de try/catch
    // e sem await (fire-and-forget).
    // ------------------------------------------------------------------
    try {
      const bruto = sessionStorage.getItem('pb_auth') || ''
      let token = ''
      if (bruto) {
        try {
          const parsed = JSON.parse(bruto) as { token?: string }
          token = parsed?.token || ''
        } catch {
          token = ''
        }
      }
      const corpo = JSON.stringify({
        origem: 'RaceLiveErrorBoundary',
        mensagem: erro?.message || String(erro),
        nome: erro?.name || 'Error',
        pilha: (erro?.stack || '').slice(0, 4000),
        componentes: (info?.componentStack || '').slice(0, 4000),
        pagina: window.location.pathname + window.location.search,
        agente: navigator.userAgent.slice(0, 300),
        largura: window.innerWidth,
        altura: window.innerHeight,
        quando: new Date().toISOString(),
      })
      fetch('/backend/v1/telemetry/client-error', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: token } : {}),
        },
        body: corpo,
        keepalive: true,
      }).catch(() => {})
    } catch {
      /* telemetria nunca quebra a tela de erro */
    }
  }

  private handleReload = () => {
    // Recarga completa da página: limpa também qualquer estado de React pendente.
    window.location.reload()
  }

  private handleReset = () => {
    this.setState({ erro: null, info: null })
  }

  render() {
    const { erro, info } = this.state
    if (!erro) return this.props.children

    return (
      <div className="flex min-h-[70vh] items-center justify-center p-6">
        <div
          role="alert"
          className="mx-auto max-w-lg space-y-4 rounded-lg border border-red-500/40 bg-red-500/10 p-6 text-center"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-red-500/40 bg-red-500/20 text-red-400">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-bold text-foreground">Erro no painel da corrida ao vivo</h2>
          <p className="text-xs text-muted-foreground">
            O painel não pôde ser exibido, mas o restante do APEX segue funcionando. Você pode
            tentar novamente ou voltar à Temporada.
          </p>
          <details className="mx-auto max-w-md rounded bg-black/40 p-2 text-left text-[11px] font-mono text-muted-foreground">
            <summary className="cursor-pointer text-foreground">Detalhes técnicos</summary>
            <p className="mt-1 break-words">{erro.message || String(erro)}</p>
            {info?.componentStack && (
              <pre className="apx-scroll-host mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words">
                {info.componentStack}
              </pre>
            )}
          </details>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-1.5 rounded-md border border-border/60 px-3 py-1.5 text-xs font-mono text-foreground hover:bg-black/30"
            >
              <RotateCcw className="h-3 w-3" /> Tentar novamente
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center gap-1.5 rounded-md border border-border/60 px-3 py-1.5 text-xs font-mono text-foreground hover:bg-black/30"
            >
              <RotateCcw className="h-3 w-3" /> Recarregar página
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.href = '/temporada'
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-mono font-bold text-primary-foreground hover:bg-primary/90"
            >
              <Home className="h-3 w-3" /> Voltar à Temporada
            </button>
          </div>
        </div>
      </div>
    )
  }
}
