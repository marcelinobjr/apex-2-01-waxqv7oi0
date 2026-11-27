// src/components/BetaAccessBlockScreen.tsx
// APEX GP Manager 2.0 — BETA-ACCESS-01: Tela de Bloqueio de Acesso Beta
// Exibida quando o usuário não possui convite autorizado pelo SUPERADMIN.

import { useState } from 'react'
import { Sparkles, KeyRound, LogOut, ShieldAlert, ArrowRight, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/contexts/AuthContext'
import { toast } from 'sonner'
import { findBetaInviteByCode, evaluateBetaAccess } from '@/services/betaAccessService'

interface BetaAccessBlockScreenProps {
  onAccessGranted?: () => void
}

export function BetaAccessBlockScreen({ onAccessGranted }: BetaAccessBlockScreenProps) {
  const { user, logout } = useAuth()
  const [inviteCode, setInviteCode] = useState('')
  const [claiming, setClaiming] = useState(false)
  const [showCodeInput, setShowCodeInput] = useState(false)

  const handleClaimCode = async (e: React.FormEvent) => {
    e.preventDefault()
    const code = inviteCode.trim().toUpperCase()
    if (!code) {
      toast.error('Digite o código de convite.')
      return
    }

    setClaiming(true)
    try {
      const invite = await findBetaInviteByCode(code)
      if (!invite) {
        toast.error('Código de convite inválido ou não encontrado.')
        setClaiming(false)
        return
      }

      if (invite.status === 'REVOKED') {
        toast.error('Este código de convite foi revogado pela administração.')
        setClaiming(false)
        return
      }

      if (invite.status === 'EXPIRED') {
        toast.error('Este código de convite expirou.')
        setClaiming(false)
        return
      }

      // Se o convite já foi aceito por outro usuário
      if (
        invite.status === 'ACCEPTED' &&
        invite.accepted_by_user_id &&
        invite.accepted_by_user_id !== user?.id
      ) {
        toast.error('Este convite já foi utilizado por outra conta.')
        setClaiming(false)
        return
      }

      // Validar acesso avaliando diretamente
      const evaluation = await evaluateBetaAccess(user, { bypassCache: true })
      if (evaluation.hasAccess) {
        toast.success('Acesso Beta liberado com sucesso! Bem-vindo ao grid.')
        if (onAccessGranted) {
          onAccessGranted()
        } else {
          window.location.reload()
        }
      } else {
        // Se o convite estava pendente para outro e-mail, vincular ou avisar
        if (invite.email.toLowerCase() !== (user?.email || '').toLowerCase()) {
          toast.error(
            `Este código foi emitido exclusivamente para o e-mail convidado (${invite.email}). Entre em contato com o SUPERADMIN caso necessite transferir seu convite.`,
          )
        } else {
          // Reavalia com bypass
          window.location.reload()
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao processar código de convite'
      toast.error(msg)
    } finally {
      setClaiming(false)
    }
  }

  return (
    <div className="min-h-[85vh] flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-300">
      <div className="max-w-xl w-full rounded-2xl border border-amber-500/30 bg-card/85 p-6 sm:p-10 backdrop-blur-xl shadow-2xl space-y-6 relative overflow-hidden">
        {/* Glow de fundo */}
        <div className="absolute -top-24 -right-24 w-60 h-60 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-60 h-60 bg-primary/10 rounded-full blur-3xl pointer-events-none" />

        {/* Cabeçalho */}
        <div className="text-center space-y-3">
          <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mx-auto text-amber-400 shadow-inner">
            <Sparkles className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <span className="text-[11px] font-mono uppercase tracking-widest text-amber-400 font-bold inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/20">
              <ShieldAlert className="w-3.5 h-3.5" /> Fase Beta Fechada
            </span>
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              Aguarde o lançamento — acesso por convite
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed max-w-md mx-auto">
            O <strong className="text-white">APEX GP Manager 2.0</strong> está em fase restrita de
            testes para pilotos convidados. Seu cadastro está confirmado, mas o acesso ao jogo
            requer uma autorização emitida pelo SUPERADMIN.
          </p>
        </div>

        {/* Detalhes da conta logada */}
        {user && (
          <div className="rounded-xl border border-border/60 bg-black/40 p-4 text-xs font-mono space-y-2">
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Conta cadastrada:</span>
              <span className="text-white font-bold truncate max-w-[220px]">{user.email}</span>
            </div>
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Status de acesso:</span>
              <span className="text-amber-400 font-bold flex items-center gap-1">
                Aguardando autorização administrativa
              </span>
            </div>
          </div>
        )}

        {/* Formulário de resgate de código (se o usuário tiver recebido código manualmente) */}
        {showCodeInput ? (
          <form onSubmit={handleClaimCode} className="space-y-3 pt-2">
            <div className="space-y-1.5">
              <label
                htmlFor="invite_code"
                className="text-xs font-mono uppercase text-muted-foreground flex items-center gap-1.5"
              >
                <KeyRound className="w-3.5 h-3.5 text-primary" /> Digite seu código de convite
              </label>
              <div className="flex gap-2">
                <Input
                  id="invite_code"
                  type="text"
                  placeholder="Ex: APEX-BETA-XXXXX"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  className="font-mono uppercase text-sm tracking-wider bg-black/60 border-border/80"
                  autoFocus
                />
                <Button
                  type="submit"
                  disabled={claiming}
                  className="font-mono font-bold shrink-0 gap-1.5"
                >
                  {claiming ? 'Validando...' : 'Ativar'}
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </form>
        ) : (
          <div className="text-center pt-2">
            <button
              type="button"
              onClick={() => setShowCodeInput(true)}
              className="text-xs font-mono text-primary hover:text-primary/80 underline underline-offset-4 flex items-center gap-1.5 mx-auto"
            >
              <KeyRound className="w-3.5 h-3.5" /> Possui um código de convite emitido pelo admin?
            </button>
          </div>
        )}

        {/* Destaque das instruções */}
        <div className="rounded-xl bg-card/40 border border-border/40 p-4 space-y-2 text-xs text-muted-foreground leading-relaxed">
          <p className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              Assim que o SUPERADMIN autorizar seu e-mail no painel, seu acesso será liberado
              automaticamente sem necessidade de novo cadastro.
            </span>
          </p>
          <p className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              Pilotos autorizados no Beta recebem pacote com benefício{' '}
              <strong className="text-white">Beta Tester Premium</strong> habilitado na conta.
            </span>
          </p>
        </div>

        {/* Ações de navegação */}
        <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-border/30">
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.location.reload()}
            className="w-full sm:w-auto font-mono text-xs"
          >
            Verificar Acesso Novamente
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={logout}
            className="w-full sm:w-auto text-xs font-mono text-muted-foreground hover:text-white gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" /> Sair da Conta
          </Button>
        </div>
      </div>
    </div>
  )
}
