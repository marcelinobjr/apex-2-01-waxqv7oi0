// src/components/career/CommissionerSwapErrorBoundary.tsx
// COMMISSIONER-01 v0.0.790 — proteção de render do diálogo de inversão.
//
// A tela preta original acontecia porque a prévia é calculada durante o RENDER
// (useMemo → buildSwapPreview → validateSwap → hasBlockingSeasonEvent) e
// qualquer throw derrubava a página inteira (sem limite de erro no fluxo).
// Este boundary captura erros de render DO PRÓPRIO diálogo: a página, a
// navegação e o resto do APEX continuam de pé; a mensagem aparece DENTRO do
// diálogo, que pode ser fechado e reaberto (reset ao fechar); a info técnica
// (mensagem + stack) fica registrada para diagnóstico. NUNCA simula prévia
// válida nem oculta o erro original.

import { Component, type ErrorInfo, type ReactNode } from 'react'
import { RefreshCw, ShieldAlert } from 'lucide-react'

interface Props {
  /** Diálogo/children protegidos. */
  children: ReactNode
  /** Chamado ao fechar a mensagem de erro (fecha/reabre o diálogo). */
  onReset?: () => void
}

interface State {
  erro: Error | null
  info: ErrorInfo | null
}

export class CommissionerSwapErrorBoundary extends Component<Props, State> {
  state: State = { erro: null, info: null }

  static getDerivedStateFromError(erro: Error): Partial<State> {
    return { erro }
  }

  componentDidCatch(erro: Error, info: ErrorInfo) {
    // Info técnica para diagnóstico — NÃO oculta o erro original (console).
    // eslint-disable-next-line no-console
    console.error('[CommissionerSwap] falha de render capturada:', erro, info.componentStack)
    this.setState({ info })
  }

  render() {
    const { erro, info } = this.state
    if (!erro) return this.props.children

    return (
      <div
        role="alert"
        className="mx-auto my-6 max-w-lg space-y-3 rounded-lg border border-red-500/40 bg-red-500/10 p-4"
      >
        <p className="flex items-center gap-2 text-sm font-semibold text-red-400">
          <ShieldAlert className="h-4 w-4" /> Falha ao renderizar o diálogo de inversão
        </p>
        <p className="text-xs text-muted-foreground">
          A operação foi interrompida, mas o restante do APEX segue funcionando. Você pode fechar e
          reabrir o diálogo para tentar novamente.
        </p>
        <details className="rounded bg-black/40 p-2 text-[11px] font-mono text-muted-foreground">
          <summary className="cursor-pointer text-foreground">Detalhes técnicos</summary>
          <p className="mt-1 break-words">{erro.message || String(erro)}</p>
          {info?.componentStack && (
            <pre className="apx-scroll-host mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words">
              {info.componentStack}
            </pre>
          )}
        </details>
        <button
          type="button"
          onClick={() => {
            this.setState({ erro: null, info: null })
            this.props.onReset?.()
          }}
          className="inline-flex items-center gap-1.5 rounded-md border border-border/60 px-3 py-1.5 text-xs font-mono text-foreground hover:bg-black/30"
        >
          <RefreshCw className="h-3 w-3" /> Fechar e reabrir diálogo
        </button>
      </div>
    )
  }
}
