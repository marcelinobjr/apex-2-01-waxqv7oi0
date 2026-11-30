import React from 'react'
import { AlertTriangle, RefreshCw, ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Props = {
  children: React.ReactNode
  /** Nome amigável da tela, exibido na mensagem de erro. */
  label?: string
}
type State = { error: Error | null }

/**
 * PAGES-ERR-BOUNDARY-01: boundary de render reutilizável para telas de jogo
 * (mesmo padrão do RaceLiveErrorBoundary da /temporada/corrida-live).
 *
 * Exceção em qualquer ponto da renderização mostra mensagem legível + botão
 * "Tentar novamente" — nunca derruba a árvore (tela preta/overlay vazio).
 *
 * GRUPO A (29/11/2026): incorporado do APEX 2.0 sem alteração de lógica.
 */
export class PageErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[PageErrorBoundary] erro capturado:', error, info.componentStack)
  }

  handleRetry = () => {
    this.setState({ error: null })
  }

  handleGoHome = () => {
    window.location.href = '/painel'
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 p-6 text-center">
          <div className="p-3 rounded-full bg-destructive/10 border border-destructive/40">
            <AlertTriangle className="w-8 h-8 text-destructive" />
          </div>
          <h1 className="text-xl font-bold">Algo deu errado nesta tela</h1>
          <p className="text-sm text-muted-foreground max-w-md">
            {this.props.label || 'Esta página'} encontrou um erro inesperado, mas o resto do jogo
            continua funcionando. Você pode tentar de novo ou voltar ao painel.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button onClick={this.handleRetry}>
              <RefreshCw className="w-4 h-4 mr-1.5" /> Tentar novamente
            </Button>
            <Button variant="outline" onClick={this.handleGoHome}>
              <ArrowLeft className="w-4 h-4 mr-1.5" /> Ir para o Painel
            </Button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
