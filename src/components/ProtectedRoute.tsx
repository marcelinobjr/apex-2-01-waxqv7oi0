import { useEffect, useState, useCallback } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import { evaluateBetaAccess, type BetaAccessEvaluation } from '@/services/betaAccessService'
import { BetaAccessBlockScreen } from '@/components/BetaAccessBlockScreen'

export function AccessDeniedScreen() {
  return (
    <div className="min-h-[70vh] flex items-center justify-center p-6 animate-in fade-in">
      <div className="max-w-md w-full rounded-2xl border border-red-500/30 bg-card/70 p-8 backdrop-blur shadow-2xl text-center space-y-5">
        <div className="w-16 h-16 rounded-2xl bg-red-500/10 border border-red-500/30 flex items-center justify-center mx-auto text-red-400">
          <svg
            className="w-8 h-8"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
            />
          </svg>
        </div>
        <div className="space-y-2">
          <span className="text-[11px] font-mono uppercase tracking-widest text-red-400 font-bold">
            Segurança Paddock APEX
          </span>
          <h2 className="text-2xl font-extrabold text-white tracking-tight">Acesso Restrito</h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Esta área é de acesso restrito e exclusiva para administradores credenciados do sistema
            (papel <code className="text-red-400 font-mono">admin</code>). Seu usuário não possui
            permissão de acesso a este módulo.
          </p>
        </div>
        <div className="pt-2 flex flex-col sm:flex-row gap-2 justify-center">
          <a
            href="/painel"
            className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-primary text-primary-foreground font-mono font-bold text-xs hover:bg-primary/90 transition-colors"
          >
            Voltar ao Painel
          </a>
          <a
            href="/"
            className="inline-flex items-center justify-center px-4 py-2 rounded-lg border border-border/50 bg-black/40 text-muted-foreground hover:text-white font-mono text-xs transition-colors"
          >
            Página Inicial
          </a>
        </div>
      </div>
    </div>
  )
}

interface ProtectedRouteProps {
  children: React.ReactNode
  requireAdmin?: boolean
  skipBetaGate?: boolean
}

export default function ProtectedRoute({
  children,
  requireAdmin = false,
  skipBetaGate = false,
}: ProtectedRouteProps) {
  const { user, loading, isAdmin, isSuperAdmin } = useAuth()
  const location = useLocation()

  // Estado da verificação Beta
  const [betaEvaluation, setBetaEvaluation] = useState<BetaAccessEvaluation | null>(null)
  const [evaluatingBeta, setEvaluatingBeta] = useState<boolean>(true)

  const checkBetaAccess = useCallback(async () => {
    if (!user) {
      setEvaluatingBeta(false)
      return
    }

    // SUPERADMIN tem acesso total irrestrito sempre
    if (isSuperAdmin) {
      setBetaEvaluation({ hasAccess: true, reason: 'SUPERADMIN' })
      setEvaluatingBeta(false)
      return
    }

    try {
      const evaluation = await evaluateBetaAccess(user)
      setBetaEvaluation(evaluation)
    } catch (err) {
      console.warn('[ProtectedRoute] Erro ao avaliar acesso beta:', err)
      // Se houver erro de rede, mantém defensivo ou permite se admin
      if (isAdmin) {
        setBetaEvaluation({ hasAccess: true, reason: 'ADMIN' })
      } else {
        setBetaEvaluation({ hasAccess: false, reason: 'NO_INVITE' })
      }
    } finally {
      setEvaluatingBeta(false)
    }
  }, [user, isAdmin, isSuperAdmin])

  useEffect(() => {
    if (!loading && !user) {
      toast.error('Faça login para acessar o grid')
      setEvaluatingBeta(false)
    } else if (user) {
      void checkBetaAccess()
    }
  }, [loading, user, checkBetaAccess])

  if (loading || (user && evaluatingBeta && !skipBetaGate && !isSuperAdmin))
    return (
      <div className="page-loader">
        <span />
        <span />
        <span />
        <span />
        <span />
      </div>
    )

  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />

  // 1. Gate de segurança para rota ADM
  if (requireAdmin && !isAdmin) {
    return <AccessDeniedScreen />
  }

  // 2. Gate central do BETA-ACCESS-01:
  // Se não for rota administrativa com privilégio admin e não for SUPERADMIN,
  // usuário sem convite vê a tela de bloqueio "Aguarde o lançamento — acesso por convite"
  if (!skipBetaGate && !isSuperAdmin) {
    if (betaEvaluation && !betaEvaluation.hasAccess) {
      return (
        <BetaAccessBlockScreen
          onAccessGranted={() => {
            void checkBetaAccess()
          }}
        />
      )
    }
  }

  return children
}
