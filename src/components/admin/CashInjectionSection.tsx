import { useState, useEffect, useMemo } from 'react'
import { DollarSign, ShieldAlert, CheckCircle2, ArrowRight, Building2, User } from 'lucide-react'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { isUserSuperAdmin } from '@/services/authorizationService'
import { careerService, injectCash, type GlobalCareerItem } from '@/services/career'
import { teams } from '@/data/game'
import { assetsResolver } from '@/services/assetsResolver'

export interface CashInjectionSectionProps {
  user?: {
    id?: string
    role?: string
    email?: string
    name?: string
    [key: string]: any
  } | null
  userRole?: string
  onSuccess?: () => void
}

export function CashInjectionSection({ user, userRole, onSuccess }: CashInjectionSectionProps) {
  // Gate SUPERADMIN via authorizationService ou prop direta
  const userToCheck = useMemo(() => {
    if (user) {
      return userRole ? { ...user, role: userRole } : user
    }
    if (userRole) {
      return { role: userRole }
    }
    return null
  }, [user, userRole])

  const isSuperAdmin = isUserSuperAdmin(userToCheck)

  const [careers, setCareers] = useState<GlobalCareerItem[]>([])
  const [loadingCareers, setLoadingCareers] = useState(true)
  const [selectedCareerId, setSelectedCareerId] = useState<string>('')
  const [selectedTeamId, setSelectedTeamId] = useState<string>('')
  const [amountStr, setAmountStr] = useState<string>('')
  const [reason, setReason] = useState<string>('')
  const [submitting, setSubmitting] = useState(false)
  const [lastReceipt, setLastReceipt] = useState<{
    idempotencyKey: string
    teamName: string
    amount: number
  } | null>(null)

  // Carregar carreiras globais se for SUPERADMIN
  useEffect(() => {
    if (!isSuperAdmin) return
    let isMounted = true

    const loadCareers = async () => {
      try {
        setLoadingCareers(true)
        const list = await careerService.listAllGlobalCareers()
        if (isMounted) {
          setCareers(list)
          if (list.length > 0) {
            setSelectedCareerId(list[0].career.id)
          }
        }
      } catch (err) {
        console.error('Erro ao carregar carreiras no CashInjectionSection:', err)
        toast.error('Não foi possível carregar as carreiras para injeção de caixa.')
      } finally {
        if (isMounted) setLoadingCareers(false)
      }
    }

    loadCareers()

    return () => {
      isMounted = false
    }
  }, [isSuperAdmin])

  // Identificar carreira selecionada
  const selectedCareerItem = useMemo(() => {
    return careers.find((c) => c.career.id === selectedCareerId) || null
  }, [careers, selectedCareerId])

  // Lista de equipes da carreira selecionada (equipes participantes do grid congelado)
  const availableTeams = useMemo(() => {
    if (!selectedCareerItem?.career) return []
    const frozenConfigs = selectedCareerItem.career.teams_config_frozen || []

    if (frozenConfigs.length > 0) {
      return frozenConfigs.map((tc) => {
        const teamObj = teams.find((t) => t.id === tc.teamId)
        return {
          id: tc.teamId,
          name: tc.teamName || teamObj?.nome || tc.teamId,
          code: tc.teamCode || teamObj?.codigo || 'GP',
          isManaged: tc.teamId === selectedCareerItem.career.managed_team_id,
        }
      })
    }

    // Fallback para todas as equipes canônicas
    return teams.map((t) => ({
      id: t.id,
      name: t.nome,
      code: t.codigo,
      isManaged: t.id === selectedCareerItem.career.managed_team_id,
    }))
  }, [selectedCareerItem])

  // Ajustar equipe selecionada padrão quando a carreira mudar
  useEffect(() => {
    if (availableTeams.length > 0) {
      // Priorizar a equipe gerenciada pelo jogador, ou a primeira do grid
      const managed = availableTeams.find((t) => t.isManaged)
      setSelectedTeamId(managed ? managed.id : availableTeams[0].id)
    } else {
      setSelectedTeamId('')
    }
  }, [availableTeams])

  // Se não for SUPERADMIN, não renderiza nada (Gate SUPERADMIN)
  if (!isSuperAdmin) {
    return null
  }

  const parsedAmount = parseFloat(amountStr)
  const isAmountValid = !isNaN(parsedAmount) && parsedAmount > 0
  const isReasonValid = reason.trim().length > 0
  const canConfirm =
    isAmountValid && isReasonValid && !submitting && !!selectedCareerId && !!selectedTeamId

  const handleConfirmInjection = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!canConfirm || !selectedCareerItem) return

    setSubmitting(true)
    try {
      const adminUserId = user?.id || (user as any)?.record?.id || ''
      const res = await injectCash({
        careerId: selectedCareerId,
        teamId: selectedTeamId,
        amount: parsedAmount,
        reason: reason.trim(),
        adminUserId,
      })

      const teamObj = availableTeams.find((t) => t.id === selectedTeamId)
      const teamName = teamObj?.name || selectedTeamId

      toast.success(
        `Injeção confirmada: +US$ ${parsedAmount.toLocaleString('pt-BR')} creditados para ${teamName}!`,
      )

      setLastReceipt({
        idempotencyKey: res.receipt.idempotency_key,
        teamName,
        amount: parsedAmount,
      })

      // Limpar formulário mantendo seleção de carreira
      setAmountStr('')
      setReason('')

      if (onSuccess) {
        onSuccess()
      }
    } catch (err: any) {
      console.error('Falha ao injetar caixa:', err)
      toast.error(err?.message || 'Erro ao executar injeção de caixa.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Card className="rounded-2xl border border-emerald-500/30 bg-card/60 backdrop-blur shadow-2xl relative overflow-hidden">
      <CardHeader className="pb-4 border-b border-border/40">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <DollarSign className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-mono uppercase tracking-widest text-emerald-400 font-bold">
                  AUTORIDADE SUPERADMIN
                </span>
                <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/40 text-[10px] font-mono">
                  ADMIN-CASH-INJECT-01
                </Badge>
              </div>
              <CardTitle className="text-xl font-extrabold text-white">Injeção de Caixa</CardTitle>
              <CardDescription className="text-xs text-muted-foreground mt-0.5">
                Crédito financeiro no caixa da equipe via ledger oficial com emissão de recibo
                idempotente em <code className="text-zinc-300">career_receipts</code>.
              </CardDescription>
            </div>
          </div>

          <Badge
            variant="outline"
            className="border-emerald-500/40 text-emerald-400 text-xs font-mono w-fit"
          >
            Saldo Atualizado em /equipe/financas
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="pt-6 space-y-6">
        {loadingCareers ? (
          <div className="py-8 text-center text-muted-foreground font-mono text-xs">
            Carregando carreiras do sistema...
          </div>
        ) : careers.length === 0 ? (
          <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300 text-xs font-mono">
            Nenhuma carreira encontrada no sistema para injeção.
          </div>
        ) : (
          <form onSubmit={handleConfirmInjection} className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Seletor de Carreira */}
              <div className="space-y-2">
                <label className="text-xs font-mono uppercase text-muted-foreground flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-primary" /> Carreira Alvo
                </label>
                <select
                  value={selectedCareerId}
                  onChange={(e) => setSelectedCareerId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-border/60 bg-black/50 text-white text-xs font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
                >
                  {careers.map((c) => (
                    <option key={c.career.id} value={c.career.id}>
                      {c.career.name} — {c.userName} ({c.teamName})
                    </option>
                  ))}
                </select>
                {selectedCareerItem && (
                  <p className="text-[11px] font-mono text-muted-foreground">
                    Dono: <strong className="text-white">{selectedCareerItem.userName}</strong> (
                    {selectedCareerItem.userEmail}) · Ano: {selectedCareerItem.seasonYear}
                  </p>
                )}
              </div>

              {/* Seletor de Equipe */}
              <div className="space-y-2">
                <label className="text-xs font-mono uppercase text-muted-foreground flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-emerald-400" /> Equipe Beneficiária
                </label>
                <select
                  value={selectedTeamId}
                  onChange={(e) => setSelectedTeamId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-border/60 bg-black/50 text-white text-xs font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
                >
                  {availableTeams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.code}) {t.isManaged ? '★ [Equipe do Jogador]' : '[IA]'}
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-2 pt-0.5">
                  {selectedTeamId && (
                    <img
                      src={assetsResolver.teamEmblem(selectedTeamId)}
                      alt=""
                      className="w-5 h-5 rounded object-contain bg-black/40 border border-border/40 p-0.5"
                    />
                  )}
                  <span className="text-[11px] font-mono text-muted-foreground">
                    {availableTeams.find((t) => t.id === selectedTeamId)?.isManaged
                      ? 'Crédito direto no saldo cash_balance da equipe do jogador'
                      : 'Crédito na carteira canônica de solvência da equipe de IA'}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              {/* Campo de Valor em US$ */}
              <div className="space-y-2">
                <label className="text-xs font-mono uppercase text-muted-foreground flex items-center justify-between">
                  <span>Valor em US$</span>
                  <span className="text-emerald-400 font-bold">Deve ser &gt; 0</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-mono text-xs">
                    $
                  </span>
                  <Input
                    type="number"
                    min="1"
                    step="1000"
                    placeholder="Ex: 5000000 (US$ 5M)"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    className="pl-7 bg-black/50 border-border/60 text-xs font-mono text-emerald-300 font-bold"
                  />
                </div>
                <div className="flex gap-1.5 flex-wrap pt-1">
                  {[1_000_000, 5_000_000, 10_000_000, 25_000_000].map((quick) => (
                    <button
                      key={quick}
                      type="button"
                      onClick={() => setAmountStr(String(quick))}
                      className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20"
                    >
                      +${quick / 1_000_000}M
                    </button>
                  ))}
                </div>
              </div>

              {/* Justificativa Obrigatória */}
              <div className="md:col-span-2 space-y-2">
                <label className="text-xs font-mono uppercase text-muted-foreground flex items-center justify-between">
                  <span>Justificativa Obrigatória</span>
                  <span className={isReasonValid ? 'text-emerald-400' : 'text-rose-400 font-bold'}>
                    {isReasonValid ? '✓ Preenchida' : '* Obrigatória para desbloquear'}
                  </span>
                </label>
                <Textarea
                  placeholder="Motivo regulamentar ou operacional para a injeção (ex: Ajuste de salvamento, compensação extraordinária...)"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="bg-black/50 border-border/60 text-xs font-mono resize-none h-20"
                />
              </div>
            </div>

            {/* Aviso de Auditoria e Botão de Ação */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-3 border-t border-border/40">
              <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  Ação imutável gravada no histórico de auditoria e recibos com chave UUID única.
                </span>
              </div>

              <Button
                type="submit"
                disabled={!canConfirm}
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold font-mono text-xs gap-2 shrink-0 disabled:opacity-40 disabled:cursor-not-allowed shadow-[0_0_12px_rgba(16,185,129,0.3)]"
              >
                {submitting ? (
                  'Injetando...'
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" /> Confirmar Injeção de Caixa
                  </>
                )}
              </Button>
            </div>

            {/* Recibo da Última Injeção Executada */}
            {lastReceipt && (
              <div className="p-3 rounded-xl bg-emerald-950/20 border border-emerald-500/30 text-xs font-mono space-y-1">
                <div className="flex items-center gap-1.5 text-emerald-400 font-bold">
                  <CheckCircle2 className="w-4 h-4" /> Último Recibo Gerado:
                </div>
                <p className="text-zinc-300">
                  Creditado <strong>+US$ {lastReceipt.amount.toLocaleString('pt-BR')}</strong> para{' '}
                  <strong>{lastReceipt.teamName}</strong>
                </p>
                <p className="text-[10px] text-muted-foreground break-all">
                  Chave de Idempotência:{' '}
                  <span className="text-zinc-400">{lastReceipt.idempotencyKey}</span>
                </p>
              </div>
            )}
          </form>
        )}
      </CardContent>
    </Card>
  )
}
