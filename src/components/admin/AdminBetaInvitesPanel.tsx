// src/components/admin/AdminBetaInvitesPanel.tsx
// APEX GP Manager 2.0 — BETA-ACCESS-01: Painel Administrativo de Convites Beta
//
// Funcionalidades:
// 1. Resumo no topo: Total de Convites, Pendentes, Aceitos, Revogados, Usuários Bloqueados no Sistema
// 2. Criar Convite: E-mail, código opcional/automático, benefício (PREMIUM_BETA_TESTER / etc), expiração e notas
// 3. Ações por convite: Copiar Link/Código, Reenviar (regenerar), Revogar (com justificativa)
// 4. Seção "Usuários Cadastrados Bloqueados": lista quem se cadastrou mas ainda não possui convite,
//    com botão "Autorizar" individual ou "Autorizar Todos em Lote" com 1 clique!
// 5. Auditoria em admin_audit_logs para todas as mutações.

import { useState, useEffect, useMemo, useCallback } from 'react'
import {
  Sparkles,
  Search,
  Plus,
  Copy,
  Check,
  RotateCcw,
  Ban,
  UserCheck,
  Clock,
  KeyRound,
  ShieldAlert,
  Send,
  Users,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import {
  listBetaInvites,
  createBetaInvite,
  revokeBetaInvite,
  resendBetaInvite,
  batchAuthorizeBetaUsers,
  type BetaInviteRecord,
  type BetaTargetGrant,
} from '@/services/betaAccessService'
import { listAdminUsers, type UserRecord } from '@/services/userService'
import { runBetaAccessTestSuite, type BetaTestCaseResult } from '@/data/betaAccessTestSuite'

export function AdminBetaInvitesPanel() {
  const { user: currentAdmin } = useAuth()
  const [invites, setInvites] = useState<BetaInviteRecord[]>([])
  const [users, setUsers] = useState<UserRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('ALL')
  const [copiedCode, setCopiedCode] = useState<string | null>(null)

  // Modal Novo Convite
  const [createModalOpen, setCreateModalOpen] = useState(false)
  const [createEmail, setCreateEmail] = useState('')
  const [createCode, setCreateCode] = useState('')
  const [createTargetGrant, setCreateTargetGrant] = useState<BetaTargetGrant>('PREMIUM_BETA_TESTER')
  const [createExpiresAt, setCreateExpiresAt] = useState('')
  const [createNotes, setCreateNotes] = useState('')
  const [createLoading, setCreateLoading] = useState(false)

  // Modal Revogar Convite
  const [revokeModalInvite, setRevokeModalInvite] = useState<BetaInviteRecord | null>(null)
  const [revokeReason, setRevokeReason] = useState('')
  const [revokeLoading, setRevokeLoading] = useState(false)

  // Modal Lote
  const [batchLoading, setBatchLoading] = useState(false)

  // Suíte de Testes Beta Integrada no Painel
  const [testResults, setTestResults] = useState<BetaTestCaseResult[] | null>(null)
  const [runningTests, setRunningTests] = useState(false)

  const handleRunTests = () => {
    setRunningTests(true)
    try {
      const results = runBetaAccessTestSuite()
      setTestResults(results)
      toast.success(
        `Suíte Beta-Access: ${results.filter((r) => r.status === 'PASS').length}/${results.length} testes aprovados!`,
      )
    } catch (err: unknown) {
      toast.error('Erro ao executar suíte de testes beta: ' + String(err))
    } finally {
      setRunningTests(false)
    }
  }

  const loadData = useCallback(async () => {
    try {
      const [invitesData, usersData] = await Promise.all([listBetaInvites(), listAdminUsers()])
      setInvites(invitesData)
      setUsers(usersData)
    } catch (err) {
      console.error(err)
      toast.error('Erro ao carregar dados de convites beta e usuários')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  // Identificar usuários já cadastrados que NÃO possuem convite ativo ou aceito
  // (Excluindo contas com role SUPERADMIN ou admin)
  const blockedUsers = useMemo(() => {
    const inviteEmailMap = new Set(
      invites
        .filter((i) => i.status === 'ACCEPTED' || i.status === 'PENDING')
        .map((i) => i.email.toLowerCase().trim()),
    )

    return users.filter((u) => {
      if (u.role === 'SUPERADMIN' || u.role === 'admin') return false
      const normEmail = u.email.toLowerCase().trim()
      return !inviteEmailMap.has(normEmail)
    })
  }, [users, invites])

  // Filtragem de convites
  const filteredInvites = useMemo(() => {
    const term = search.trim().toLowerCase()
    return invites.filter((inv) => {
      const matchTerm =
        !term ||
        inv.email.toLowerCase().includes(term) ||
        inv.invite_code.toLowerCase().includes(term) ||
        (inv.notes && inv.notes.toLowerCase().includes(term))
      const matchStatus = statusFilter === 'ALL' || inv.status === statusFilter
      return matchTerm && matchStatus
    })
  }, [invites, search, statusFilter])

  // Copiar código de convite ou link formatado
  const handleCopyInvite = (code: string) => {
    navigator.clipboard.writeText(code)
    setCopiedCode(code)
    toast.success(`Código ${code} copiado para a área de transferência!`)
    setTimeout(() => setCopiedCode(null), 2500)
  }

  // Criar novo convite
  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!createEmail.trim()) {
      toast.error('Informe o e-mail do usuário convidado.')
      return
    }

    setCreateLoading(true)
    try {
      const newRec = await createBetaInvite({
        email: createEmail.trim(),
        inviteCode: createCode.trim() || undefined,
        targetGrant: createTargetGrant,
        expiresAtIso: createExpiresAt ? new Date(createExpiresAt).toISOString() : undefined,
        notes: createNotes.trim() || undefined,
        adminUserId: currentAdmin?.id,
        adminUserEmail: currentAdmin?.email,
      })

      toast.success(
        `Convite criado com sucesso para ${newRec.email}! Código gerado: ${newRec.invite_code}`,
      )
      setCreateModalOpen(false)
      setCreateEmail('')
      setCreateCode('')
      setCreateExpiresAt('')
      setCreateNotes('')
      await loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao criar convite'
      toast.error(msg)
    } finally {
      setCreateLoading(false)
    }
  }

  // Revogar convite
  const handleConfirmRevoke = async () => {
    if (!revokeModalInvite) return
    if (!revokeReason.trim() || revokeReason.trim().length < 3) {
      toast.error('Informe uma justificativa para a revogação (mínimo 3 caracteres).')
      return
    }

    setRevokeLoading(true)
    try {
      await revokeBetaInvite(revokeModalInvite.id, revokeReason.trim())
      toast.success(`Convite de ${revokeModalInvite.email} revogado com sucesso.`)
      setRevokeModalInvite(null)
      setRevokeReason('')
      await loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao revogar convite'
      toast.error(msg)
    } finally {
      setRevokeLoading(false)
    }
  }

  // Reenviar / Regenerar código
  const handleResendCode = async (invite: BetaInviteRecord) => {
    try {
      const updated = await resendBetaInvite(invite.id)
      toast.success(`Novo código gerado para ${invite.email}: ${updated.invite_code}`)
      await loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao regenerar código'
      toast.error(msg)
    }
  }

  // Autorização individual de usuário bloqueado
  const handleAuthorizeSingleUser = async (u: UserRecord) => {
    try {
      const created = await createBetaInvite({
        email: u.email,
        targetGrant: 'PREMIUM_BETA_TESTER',
        notes: `Autorizado individualmente pelo painel (Usuário ID ${u.id})`,
        adminUserId: currentAdmin?.id,
        adminUserEmail: currentAdmin?.email,
      })
      toast.success(`Usuário ${u.email} autorizado! Código de convite: ${created.invite_code}`)
      await loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao autorizar usuário'
      toast.error(msg)
    }
  }

  // Autorização em lote de todos os usuários bloqueados
  const handleBatchAuthorizeAll = async () => {
    if (!blockedUsers.length) return
    setBatchLoading(true)
    try {
      const emails = blockedUsers.map((u) => u.email)
      const res = await batchAuthorizeBetaUsers(
        emails,
        'PREMIUM_BETA_TESTER',
        'Autorização em lote via Painel ADM',
      )
      toast.success(
        `Lote concluído: ${res.success} usuário(s) autorizado(s) com sucesso${res.failed > 0 ? ` (${res.failed} falhas)` : ''}.`,
      )
      await loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha no processamento em lote'
      toast.error(msg)
    } finally {
      setBatchLoading(false)
    }
  }

  const formatShortDate = (isoString?: string) => {
    if (!isoString) return '-'
    const d = new Date(isoString)
    return d.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
  }

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'ACCEPTED':
        return (
          <Badge className="bg-emerald-500/20 text-emerald-400 border-emerald-500/40 text-[10px] font-mono font-bold">
            ACEITO / ATIVO
          </Badge>
        )
      case 'PENDING':
        return (
          <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/40 text-[10px] font-mono font-bold">
            PENDENTE
          </Badge>
        )
      case 'REVOKED':
        return (
          <Badge className="bg-rose-500/20 text-rose-400 border-rose-500/40 text-[10px] font-mono font-bold">
            REVOGADO
          </Badge>
        )
      case 'EXPIRED':
        return (
          <Badge className="bg-zinc-500/20 text-zinc-400 border-zinc-500/40 text-[10px] font-mono font-bold">
            EXPIRADO
          </Badge>
        )
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }

  return (
    <div className="space-y-6 animate-in fade-in">
      {/* 1. CARDS DE MÉTRICAS */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3">
        <Card className="bg-card/60 border-border/50 backdrop-blur">
          <CardHeader className="p-3.5 pb-1">
            <CardDescription className="text-[11px] font-mono uppercase flex items-center gap-1.5 text-muted-foreground">
              <Sparkles className="w-3.5 h-3.5 text-primary" /> Total Convites
            </CardDescription>
            <CardTitle className="text-2xl font-black font-mono text-white">
              {invites.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3.5 pt-1 text-[11px] text-muted-foreground">
            Emitidos pelo admin
          </CardContent>
        </Card>

        <Card className="bg-card/60 border-border/50 backdrop-blur">
          <CardHeader className="p-3.5 pb-1">
            <CardDescription className="text-[11px] font-mono uppercase flex items-center gap-1.5 text-amber-400">
              <Clock className="w-3.5 h-3.5" /> Pendentes
            </CardDescription>
            <CardTitle className="text-2xl font-black font-mono text-amber-400">
              {invites.filter((i) => i.status === 'PENDING').length}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3.5 pt-1 text-[11px] text-muted-foreground">
            Aguardando login
          </CardContent>
        </Card>

        <Card className="bg-card/60 border-border/50 backdrop-blur">
          <CardHeader className="p-3.5 pb-1">
            <CardDescription className="text-[11px] font-mono uppercase flex items-center gap-1.5 text-emerald-400">
              <UserCheck className="w-3.5 h-3.5" /> Aceitos / No Grid
            </CardDescription>
            <CardTitle className="text-2xl font-black font-mono text-emerald-400">
              {invites.filter((i) => i.status === 'ACCEPTED').length}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3.5 pt-1 text-[11px] text-muted-foreground">
            Acesso liberado
          </CardContent>
        </Card>

        <Card className="bg-card/60 border-border/50 backdrop-blur">
          <CardHeader className="p-3.5 pb-1">
            <CardDescription className="text-[11px] font-mono uppercase flex items-center gap-1.5 text-rose-400">
              <Ban className="w-3.5 h-3.5" /> Revogados
            </CardDescription>
            <CardTitle className="text-2xl font-black font-mono text-rose-400">
              {invites.filter((i) => i.status === 'REVOKED').length}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3.5 pt-1 text-[11px] text-muted-foreground">
            Acesso cancelado
          </CardContent>
        </Card>

        <Card className="bg-card/60 border-border/50 backdrop-blur col-span-2 md:col-span-1">
          <CardHeader className="p-3.5 pb-1">
            <CardDescription className="text-[11px] font-mono uppercase flex items-center gap-1.5 text-yellow-400">
              <ShieldAlert className="w-3.5 h-3.5" /> Usuários Bloqueados
            </CardDescription>
            <CardTitle className="text-2xl font-black font-mono text-yellow-400">
              {blockedUsers.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3.5 pt-1 text-[11px] text-muted-foreground">
            Cadastrados sem convite
          </CardContent>
        </Card>
      </div>

      {/* 2. SEÇÃO: USUÁRIOS CADASTRADOS AGUARDANDO AUTORIZAÇÃO (BLOQUEADOS) */}
      {blockedUsers.length > 0 && (
        <Card className="border-amber-500/40 bg-card/60 backdrop-blur shadow-lg">
          <CardHeader className="pb-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base font-extrabold flex items-center gap-2 text-white">
                <Users className="w-4 h-4 text-amber-400" />
                Usuários Cadastrados Aguardando Autorização ({blockedUsers.length})
              </CardTitle>
              <CardDescription className="text-xs">
                Usuários reais já registrados no banco que estão vendo a tela de bloqueio Beta.
                Autorize-os individualmente ou com 1 clique em lote.
              </CardDescription>
            </div>
            <Button
              onClick={handleBatchAuthorizeAll}
              disabled={batchLoading}
              className="bg-amber-500 hover:bg-amber-600 text-black font-mono font-bold text-xs gap-1.5 shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              {batchLoading
                ? 'Autorizando Lote...'
                : `Autorizar Todos em Lote (${blockedUsers.length})`}
            </Button>
          </CardHeader>
          <CardContent>
            <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
              {blockedUsers.map((u) => (
                <div
                  key={u.id}
                  className="p-2.5 rounded-lg border border-border/40 bg-black/40 flex items-center justify-between gap-3 text-xs font-mono"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                    <span className="text-white font-bold truncate">{u.name}</span>
                    <span className="text-muted-foreground truncate">({u.email})</span>
                    <Badge variant="outline" className="text-[10px] hidden sm:inline-flex">
                      Criado em {formatShortDate(u.created)}
                    </Badge>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleAuthorizeSingleUser(u)}
                    className="text-xs font-mono font-bold h-7 gap-1 border-amber-500/40 text-amber-400 hover:bg-amber-500/10 shrink-0"
                  >
                    <UserCheck className="w-3 h-3" /> Autorizar
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 3. BARRA DE AÇÕES E BUSCA DE CONVITES */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Buscar por e-mail, código ou notas..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-black/40 border-border/60 text-xs font-mono"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-8 rounded-md border border-border/60 bg-black/40 px-2.5 text-xs font-mono text-white focus:outline-none focus:ring-1 focus:ring-primary"
          >
            <option value="ALL">Todos os status</option>
            <option value="PENDING">Pendentes</option>
            <option value="ACCEPTED">Aceitos</option>
            <option value="REVOKED">Revogados</option>
            <option value="EXPIRED">Expirados</option>
          </select>

          <Button
            size="sm"
            variant="outline"
            onClick={handleRunTests}
            disabled={runningTests}
            className="font-mono text-xs gap-1.5 border-border/80"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            {runningTests ? 'Executando...' : 'Executar Testes Beta'}
          </Button>

          <Button
            size="sm"
            onClick={() => setCreateModalOpen(true)}
            className="bg-primary hover:bg-primary/90 text-primary-foreground font-mono font-bold text-xs gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> Novo Convite
          </Button>
        </div>
      </div>

      {/* 3B. CARD DE RESULTADOS DA SUÍTE DE TESTES (QUANDO EXECUTADA) */}
      {testResults && (
        <Card className="border-border/60 bg-black/40 backdrop-blur">
          <CardHeader className="py-3 px-4 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-xs font-mono font-bold text-white flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-400" />
                Resultado da Suíte Canônica BETA-ACCESS-01
              </CardTitle>
              <CardDescription className="text-[11px] font-mono">
                {testResults.filter((r) => r.status === 'PASS').length} aprovados de{' '}
                {testResults.length} cenários (BETA-01 a BETA-06)
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setTestResults(null)}
              className="text-[11px] font-mono h-7 px-2 text-muted-foreground"
            >
              Ocultar
            </Button>
          </CardHeader>
          <CardContent className="py-2 px-4 space-y-1.5">
            {testResults.map((t) => (
              <div
                key={t.id}
                className="p-2 rounded bg-black/50 border border-border/40 flex items-center justify-between gap-3 text-xs font-mono"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Badge
                    variant="outline"
                    className={
                      t.status === 'PASS'
                        ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10 text-[10px]'
                        : 'border-rose-500/40 text-rose-400 bg-rose-500/10 text-[10px]'
                    }
                  >
                    {t.id}: {t.status}
                  </Badge>
                  <span className="text-white font-bold truncate">{t.name}</span>
                </div>
                <span className="text-[11px] text-muted-foreground truncate hidden sm:inline-block max-w-sm">
                  {t.details}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* 4. TABELA / LISTA DE CONVITES BETA */}
      <Card className="bg-card/60 border-border/50 backdrop-blur">
        <CardContent className="p-0">
          {loading ? (
            <div className="py-12 text-center text-xs font-mono text-muted-foreground">
              Carregando lista de convites...
            </div>
          ) : filteredInvites.length === 0 ? (
            <div className="py-12 text-center text-xs font-mono text-muted-foreground">
              Nenhum convite encontrado para os filtros selecionados.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead>
                  <tr className="border-b border-border/40 text-[11px] text-muted-foreground uppercase bg-black/20">
                    <th className="p-3 pl-4">E-mail Convidado</th>
                    <th className="p-3">Código</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Benefício</th>
                    <th className="p-3">Data Aceite</th>
                    <th className="p-3">Validade</th>
                    <th className="p-3 pr-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {filteredInvites.map((inv) => (
                    <tr key={inv.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="p-3 pl-4">
                        <div className="font-bold text-white">{inv.email}</div>
                        {inv.notes && (
                          <div className="text-[10px] text-muted-foreground truncate max-w-xs">
                            {inv.notes}
                          </div>
                        )}
                      </td>
                      <td className="p-3">
                        <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-black/50 border border-border/60 text-white font-bold">
                          <KeyRound className="w-3 h-3 text-amber-400" />
                          <span>{inv.invite_code}</span>
                          <button
                            type="button"
                            onClick={() => handleCopyInvite(inv.invite_code)}
                            className="text-muted-foreground hover:text-white transition-colors ml-1"
                            title="Copiar código"
                          >
                            {copiedCode === inv.invite_code ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="p-3">{getStatusBadge(inv.status)}</td>
                      <td className="p-3">
                        <Badge
                          variant="outline"
                          className="text-[10px] border-amber-500/30 text-amber-300"
                        >
                          {inv.target_grant === 'PREMIUM_BETA_TESTER'
                            ? 'Beta Tester Premium'
                            : inv.target_grant}
                        </Badge>
                      </td>
                      <td className="p-3 text-muted-foreground">
                        {inv.accepted_at ? formatShortDate(inv.accepted_at) : '-'}
                      </td>
                      <td className="p-3 text-muted-foreground">
                        {inv.expires_at ? formatShortDate(inv.expires_at) : 'Sem expiração'}
                      </td>
                      <td className="p-3 pr-4 text-right space-x-1">
                        {inv.status === 'PENDING' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleResendCode(inv)}
                            className="h-7 px-2 text-[11px] text-amber-400 hover:text-amber-300"
                            title="Regenerar código de convite"
                          >
                            <RotateCcw className="w-3 h-3 mr-1" /> Reenviar
                          </Button>
                        )}
                        {inv.status !== 'REVOKED' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setRevokeModalInvite(inv)
                              setRevokeReason('')
                            }}
                            className="h-7 px-2 text-[11px] text-rose-400 hover:text-rose-300"
                          >
                            <Ban className="w-3 h-3 mr-1" /> Revogar
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* MODAL NOVO CONVITE */}
      <Dialog open={createModalOpen} onOpenChange={setCreateModalOpen}>
        <DialogContent className="sm:max-w-md bg-card/95 border-border/80 backdrop-blur">
          <form onSubmit={handleCreateInvite}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-white">
                <Sparkles className="w-4 h-4 text-primary" /> Novo Convite Beta
              </DialogTitle>
              <DialogDescription className="text-xs">
                Gere um convite nominal para liberar acesso imediato na fase beta fechada. O código
                será gerado para cópia manual.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3.5 py-4 text-xs font-mono">
              <div className="space-y-1">
                <label className="text-white font-bold">E-mail do Convidado *</label>
                <Input
                  type="email"
                  required
                  placeholder="piloto@email.com"
                  value={createEmail}
                  onChange={(e) => setCreateEmail(e.target.value)}
                  className="bg-black/50 border-border/80 text-xs font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="text-white font-bold">
                  Código de Convite (Opcional - deixe vazio para gerar automático)
                </label>
                <Input
                  type="text"
                  placeholder="Ex: APEX-BETA-VIP"
                  value={createCode}
                  onChange={(e) => setCreateCode(e.target.value.toUpperCase())}
                  className="bg-black/50 border-border/80 text-xs font-mono uppercase"
                />
              </div>

              <div className="space-y-1">
                <label className="text-white font-bold">Benefício Vinculado</label>
                <select
                  value={createTargetGrant}
                  onChange={(e) => setCreateTargetGrant(e.target.value as BetaTargetGrant)}
                  className="w-full h-9 rounded-md border border-border/80 bg-black/50 px-3 text-xs font-mono text-white"
                >
                  <option value="PREMIUM_BETA_TESTER">
                    PREMIUM_BETA_TESTER (Plano Premium + 5 Carreiras)
                  </option>
                  <option value="PREMIUM_COMPLETE">PREMIUM_COMPLETE (Acesso Completo)</option>
                  <option value="NONE">Nenhum (Apenas Acesso Free)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-white font-bold">
                  Data de Expiração do Convite (Opcional)
                </label>
                <Input
                  type="date"
                  value={createExpiresAt}
                  onChange={(e) => setCreateExpiresAt(e.target.value)}
                  className="bg-black/50 border-border/80 text-xs font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="text-white font-bold">Observações Administrativas</label>
                <Input
                  type="text"
                  placeholder="Ex: Piloto de testes da comunidade / Influenciador"
                  value={createNotes}
                  onChange={(e) => setCreateNotes(e.target.value)}
                  className="bg-black/50 border-border/80 text-xs font-mono"
                />
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCreateModalOpen(false)}
                className="text-xs font-mono"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={createLoading}
                className="text-xs font-mono font-bold"
              >
                {createLoading ? 'Gerando...' : 'Gerar Convite'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL CONFIRMAÇÃO DE REVOGAÇÃO */}
      <Dialog
        open={Boolean(revokeModalInvite)}
        onOpenChange={(open) => !open && setRevokeModalInvite(null)}
      >
        <DialogContent className="sm:max-w-md bg-card/95 border-border/80 backdrop-blur">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-400">
              <Ban className="w-4 h-4" /> Revogar Convite Beta
            </DialogTitle>
            <DialogDescription className="text-xs">
              Tem certeza que deseja revogar o acesso de{' '}
              <strong className="text-white">{revokeModalInvite?.email}</strong>? O acesso será
              derrubado imediatamente no próximo carregamento.
            </DialogDescription>
          </DialogHeader>

          <div className="py-2 space-y-2 text-xs font-mono">
            <label className="text-white font-bold">Justificativa da Revogação *</label>
            <Input
              placeholder="Ex: Teste concluído / Usuário inativo / Violação das diretrizes"
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              className="bg-black/50 border-border/80 text-xs font-mono"
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRevokeModalInvite(null)}
              className="text-xs font-mono"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={revokeLoading}
              onClick={handleConfirmRevoke}
              className="text-xs font-mono font-bold"
            >
              {revokeLoading ? 'Revogando...' : 'Confirmar Revogação'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
