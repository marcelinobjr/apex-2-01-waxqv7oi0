import { useState, useEffect, useMemo, useCallback } from 'react'
import {
  Users,
  Search,
  UserCheck,
  UserX,
  Shield,
  ShieldAlert,
  Clock,
  Calendar,
  Activity,
  ArrowUpDown,
  RefreshCw,
  TrendingUp,
  AlertTriangle,
  Award,
  Crown,
} from 'lucide-react'
import { isUserSuperAdmin } from '@/services/authorizationService'
import { logAdminAction } from '@/services/adminAuditService'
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
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { toast } from 'sonner'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import {
  listAdminUsers,
  updateUserRole,
  toggleUserDisabled,
  getAccessLogStats,
  type UserRecord,
  type AccessLogStats,
  type UserRole,
} from '@/services/userService'
import {
  getUsersUsageMetrics,
  formatPlayTime,
  formatAccessPeriod,
  type UserUsageMetrics,
} from '@/services/userAnalyticsService'

type SortField = 'last_login_at' | 'created' | 'name'
type SortOrder = 'asc' | 'desc'

export function AdminUsersPanel() {
  const { user: currentLoggedUser } = useAuth()
  const isSuper = isUserSuperAdmin(currentLoggedUser)
  const [users, setUsers] = useState<UserRecord[]>([])
  const [usageMetricsMap, setUsageMetricsMap] = useState<Record<string, UserUsageMetrics>>({})
  const [stats, setStats] = useState<AccessLogStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [search, setSearch] = useState('')
  const [sortField, setSortField] = useState<SortField>('last_login_at')
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc')

  // Modais de confirmação de ações
  const [roleModalUser, setRoleModalUser] = useState<UserRecord | null>(null)
  const [roleActionLoading, setRoleActionLoading] = useState(false)

  const [disableModalUser, setDisableModalUser] = useState<UserRecord | null>(null)
  const [disableActionLoading, setDisableActionLoading] = useState(false)

  const loadData = useCallback(async () => {
    try {
      const usersData = await listAdminUsers()
      setUsers(usersData)
      const statsData = await getAccessLogStats(usersData)
      setStats(statsData)

      // Carrega métricas consolidadas de telemetria ANLY-01
      try {
        const metricsList = await getUsersUsageMetrics()
        const map: Record<string, UserUsageMetrics> = {}
        for (const m of metricsList) {
          map[m.userId] = m
        }
        setUsageMetricsMap(map)
      } catch (err) {
        console.warn('[AdminUsersPanel] Falha ao carregar telemetria de uso:', err)
      }
    } catch (err) {
      console.error(err)
      toast.error('Erro ao carregar dados de usuários e acessos')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleRefresh = async () => {
    setRefreshing(true)
    await loadData()
    toast.success('Lista de usuários e estatísticas atualizadas')
  }

  // Filtragem e ordenação
  const filteredAndSortedUsers = useMemo(() => {
    const term = search.trim().toLowerCase()
    const filtered = users.filter((u) => {
      if (!term) return true
      return u.name.toLowerCase().includes(term) || u.email.toLowerCase().includes(term)
    })

    return filtered.sort((a, b) => {
      let valA: string | number = ''
      let valB: string | number = ''

      if (sortField === 'last_login_at') {
        valA = a.last_login_at ? new Date(a.last_login_at).getTime() : 0
        valB = b.last_login_at ? new Date(b.last_login_at).getTime() : 0
      } else if (sortField === 'created') {
        valA = new Date(a.created).getTime()
        valB = new Date(b.created).getTime()
      } else if (sortField === 'name') {
        valA = a.name.toLowerCase()
        valB = b.name.toLowerCase()
      }

      if (valA < valB) return sortOrder === 'asc' ? -1 : 1
      if (valA > valB) return sortOrder === 'asc' ? 1 : -1
      return 0
    })
  }, [users, search, sortField, sortOrder])

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortOrder('desc')
    }
  }

  // Ações de alteração de papel
  const handleConfirmRoleChange = async () => {
    if (!roleModalUser || !currentLoggedUser) return
    // Alternância com suporte ao novo modelo
    let newRole: UserRole = 'admin'
    if (roleModalUser.role === 'admin' || roleModalUser.role === 'SUPERADMIN') {
      newRole = 'PLAYER'
    } else {
      newRole = 'admin'
    }

    setRoleActionLoading(true)
    try {
      await updateUserRole(roleModalUser.id, newRole, currentLoggedUser.id, currentLoggedUser.role)
      // Auditoria
      void logAdminAction({
        action: 'CHANGE_ROLE',
        targetUserId: roleModalUser.id,
        targetUserEmail: roleModalUser.email,
        beforeState: { role: roleModalUser.role },
        afterState: { role: newRole },
        reason: `Alteração de papel de ${roleModalUser.role} para ${newRole}`,
      })

      toast.success(
        `Papel do usuário ${roleModalUser.name} alterado com sucesso para ${newRole.toUpperCase()}.`,
      )
      setUsers((prev) => prev.map((u) => (u.id === roleModalUser.id ? { ...u, role: newRole } : u)))
      setRoleModalUser(null)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao atualizar papel do usuário'
      toast.error(msg)
    } finally {
      setRoleActionLoading(false)
    }
  }

  // Ações de ativar/desativar conta
  const handleConfirmToggleDisable = async () => {
    if (!disableModalUser || !currentLoggedUser) return
    const willDisable = !disableModalUser.is_disabled

    setDisableActionLoading(true)
    try {
      await toggleUserDisabled(disableModalUser.id, willDisable, currentLoggedUser.id)
      // Auditoria
      void logAdminAction({
        action: willDisable ? 'SUSPEND_USER' : 'REACTIVATE_USER',
        targetUserId: disableModalUser.id,
        targetUserEmail: disableModalUser.email,
        beforeState: { is_disabled: disableModalUser.is_disabled },
        afterState: { is_disabled: willDisable },
        reason: willDisable ? 'Suspensão administrativa de conta' : 'Reativação de conta',
      })

      toast.success(
        `Usuário ${disableModalUser.name} ${willDisable ? 'desativado' : 'reativado'} com sucesso.`,
      )
      setUsers((prev) =>
        prev.map((u) => (u.id === disableModalUser.id ? { ...u, is_disabled: willDisable } : u)),
      )
      setDisableModalUser(null)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao alterar status de acesso'
      toast.error(msg)
    } finally {
      setDisableActionLoading(false)
    }
  }

  const formatDate = (isoString?: string) => {
    if (!isoString) return 'Nunca acessou'
    const d = new Date(isoString)
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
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

  const maxAccessCount = useMemo(() => {
    if (!stats || !stats.dailyAccess.length) return 1
    const max = Math.max(...stats.dailyAccess.map((d) => d.count))
    return max > 0 ? max : 1
  }, [stats])

  return (
    <div className="space-y-6 animate-in fade-in">
      {/* 1. RESUMO NO TOPO (MÉTRICAS & ESTATÍSTICAS) */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <Card className="bg-card/60 border-border/50 backdrop-blur">
          <CardHeader className="p-3.5 pb-1">
            <CardDescription className="text-[11px] font-mono text-muted-foreground uppercase flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-primary" /> Total Usuários
            </CardDescription>
            <CardTitle className="text-2xl font-black font-mono text-white">
              {stats?.totalUsers ?? users.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3.5 pt-1 text-[11px] text-muted-foreground">
            Cadastros no sistema
          </CardContent>
        </Card>

        <Card className="bg-card/60 border-border/50 backdrop-blur">
          <CardHeader className="p-3.5 pb-1">
            <CardDescription className="text-[11px] font-mono text-muted-foreground uppercase flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-emerald-400" /> Novos (7 dias)
            </CardDescription>
            <CardTitle className="text-2xl font-black font-mono text-emerald-400">
              +{stats?.newUsersLast7Days ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3.5 pt-1 text-[11px] text-muted-foreground">
            Últimos 30d: +{stats?.newUsersLast30Days ?? 0}
          </CardContent>
        </Card>

        <Card className="bg-card/60 border-border/50 backdrop-blur">
          <CardHeader className="p-3.5 pb-1">
            <CardDescription className="text-[11px] font-mono text-muted-foreground uppercase flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-blue-400" /> Acessos 24h
            </CardDescription>
            <CardTitle className="text-2xl font-black font-mono text-blue-400">
              {stats?.accessLast24Hours ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3.5 pt-1 text-[11px] text-muted-foreground">
            Sessões registradas
          </CardContent>
        </Card>

        <Card className="bg-card/60 border-border/50 backdrop-blur">
          <CardHeader className="p-3.5 pb-1">
            <CardDescription className="text-[11px] font-mono text-muted-foreground uppercase flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-purple-400" /> Acessos 7 dias
            </CardDescription>
            <CardTitle className="text-2xl font-black font-mono text-purple-400">
              {stats?.accessLast7Days ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3.5 pt-1 text-[11px] text-muted-foreground">
            Atividade semanal
          </CardContent>
        </Card>

        <Card className="bg-card/60 border-border/50 backdrop-blur">
          <CardHeader className="p-3.5 pb-1">
            <CardDescription className="text-[11px] font-mono text-muted-foreground uppercase flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" /> Sem Login +30d
            </CardDescription>
            <CardTitle className="text-2xl font-black font-mono text-amber-400">
              {stats?.usersWithoutLogin30Days ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3.5 pt-1 text-[11px] text-muted-foreground">
            Inativos ou sem login recente
          </CardContent>
        </Card>

        <Card className="bg-card/60 border-border/50 backdrop-blur">
          <CardHeader className="p-3.5 pb-1">
            <CardDescription className="text-[11px] font-mono text-muted-foreground uppercase flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-rose-400" /> Admins
            </CardDescription>
            <CardTitle className="text-2xl font-black font-mono text-rose-400">
              {users.filter((u) => u.role === 'admin').length}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3.5 pt-1 text-[11px] text-muted-foreground">
            Acesso irrestrito ao painel
          </CardContent>
        </Card>
      </div>

      {/* 2. GRÁFICO SIMPLES DE ACESSOS POR DIA (ÚLTIMOS 30 DIAS — BARRAS CSS) */}
      <Card className="bg-card/60 border-border/50 backdrop-blur">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base font-extrabold flex items-center gap-2">
                <Activity className="w-4 h-4 text-primary" /> Frequência de Acessos ao Sistema
                (Últimos 30 Dias)
              </CardTitle>
              <CardDescription className="text-xs">
                Contagem diária baseada no histórico de eventos de autenticação (access_log)
              </CardDescription>
            </div>
            <Badge variant="outline" className="font-mono text-[10px]">
              Pico diário: {maxAccessCount} acessos
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          {stats && stats.dailyAccess.length > 0 ? (
            <div className="space-y-2">
              <div className="h-28 flex items-end gap-1 sm:gap-1.5 pt-4 pb-1 overflow-x-auto">
                {stats.dailyAccess.map((day) => {
                  const heightPct = Math.round((day.count / maxAccessCount) * 100)
                  const hasData = day.count > 0
                  return (
                    <div
                      key={day.date}
                      className="flex-1 min-w-[14px] flex flex-col items-center justify-end h-full group relative"
                    >
                      {/* Tooltip simples no hover */}
                      <div className="absolute -top-7 hidden group-hover:flex items-center px-1.5 py-0.5 rounded bg-black/90 border border-primary/40 text-[10px] font-mono text-white whitespace-nowrap z-20 pointer-events-none">
                        {day.label}: {day.count} {day.count === 1 ? 'acesso' : 'acessos'}
                      </div>
                      {/* Barra CSS */}
                      <div
                        style={{ height: `${Math.max(4, heightPct)}%` }}
                        className={`w-full rounded-t transition-all ${
                          hasData
                            ? 'bg-primary/80 group-hover:bg-primary shadow-[0_0_8px_rgba(255,59,48,0.4)]'
                            : 'bg-zinc-800/40 group-hover:bg-zinc-700/60'
                        }`}
                      />
                    </div>
                  )
                })}
              </div>
              <div className="flex justify-between text-[10px] font-mono text-muted-foreground pt-1 border-t border-border/30">
                <span>{stats.dailyAccess[0]?.label}</span>
                <span>{stats.dailyAccess[Math.floor(stats.dailyAccess.length / 2)]?.label}</span>
                <span>Hoje ({stats.dailyAccess[stats.dailyAccess.length - 1]?.label})</span>
              </div>
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-muted-foreground font-mono">
              Nenhum dado de acesso recente registrado em access_log.
            </div>
          )}
        </CardContent>
      </Card>

      {/* 3. BARRA DE CONTROLES E BUSCA */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Buscar por nome ou e-mail..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-black/40 border-border/60 text-xs font-mono"
          />
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => toggleSort('last_login_at')}
            className={`text-xs font-mono gap-1.5 ${sortField === 'last_login_at' ? 'border-primary text-primary' : ''}`}
          >
            <Clock className="w-3.5 h-3.5" /> Último Acesso{' '}
            {sortField === 'last_login_at' && (sortOrder === 'desc' ? '↓' : '↑')}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => toggleSort('created')}
            className={`text-xs font-mono gap-1.5 ${sortField === 'created' ? 'border-primary text-primary' : ''}`}
          >
            <Calendar className="w-3.5 h-3.5" /> Criação{' '}
            {sortField === 'created' && (sortOrder === 'desc' ? '↓' : '↑')}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing || loading}
            className="text-xs font-mono gap-1.5"
            title="Atualizar lista de usuários"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
        </div>
      </div>

      {/* 4. TABELA DE USUÁRIOS */}
      <div className="rounded-xl border border-border/60 bg-card/60 backdrop-blur overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-black/50 border-b border-border/50 text-[11px] text-muted-foreground uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Usuário</th>
                <th className="py-3 px-4">Papel</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-center">Carreiras</th>
                <th className="py-3 px-4">
                  <button
                    type="button"
                    onClick={() => toggleSort('created')}
                    className="flex items-center gap-1 hover:text-white transition-colors"
                    title="Primeiro Acesso / Criação"
                  >
                    1º Acesso <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-4">
                  <button
                    type="button"
                    onClick={() => toggleSort('last_login_at')}
                    className="flex items-center gap-1 hover:text-white transition-colors"
                  >
                    Último Acesso <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                {/* Colunas ANLY-01 (Métricas de Uso) */}
                <th className="py-3 px-4 text-center" title="Dias distintos com tempo ativo">
                  Dias Ativos
                </th>
                <th className="py-3 px-4 text-right" title="Tempo ativo hoje">
                  Hoje
                </th>
                <th className="py-3 px-4 text-right" title="Tempo total ativo acumulado">
                  Tempo Total
                </th>
                <th className="py-3 px-4 text-center" title="Horário preferencial de acesso">
                  Preferência
                </th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/30">
              {loading ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-muted-foreground">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-primary" />
                    Carregando catálogo de usuários e telemetria...
                  </td>
                </tr>
              ) : filteredAndSortedUsers.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-muted-foreground">
                    Nenhum usuário encontrado para o filtro informado.
                  </td>
                </tr>
              ) : (
                filteredAndSortedUsers.map((u) => {
                  const isCurrent = u.id === currentLoggedUser?.id
                  const metrics = usageMetricsMap[u.id]
                  const avatarUrl = u.avatar
                    ? pb.files.getURL(
                        {
                          id: u.id,
                          collectionId: '_pb_users_auth_',
                          collectionName: 'users',
                          avatar: u.avatar,
                        } as never,
                        u.avatar,
                        { thumb: '100x100' },
                      )
                    : undefined

                  return (
                    <tr
                      key={u.id}
                      className={`hover:bg-white/[0.02] transition-colors ${
                        isCurrent ? 'bg-primary/5' : ''
                      }`}
                    >
                      {/* Nome / Email / Avatar */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <Avatar className="w-8 h-8 border border-border/50">
                            <AvatarImage src={avatarUrl} />
                            <AvatarFallback className="bg-black/60 text-[10px] font-bold">
                              {u.name.slice(0, 2).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-white truncate">{u.name}</span>
                              {isCurrent && (
                                <Badge
                                  variant="secondary"
                                  className="text-[9px] px-1 py-0 h-4 bg-primary/20 text-primary border-primary/30"
                                >
                                  Você
                                </Badge>
                              )}
                            </div>
                            <span className="text-[10px] text-muted-foreground block truncate">
                              {u.email}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Papel (SUPERADMIN / ADMIN / PLAYER) */}
                      <td className="py-3.5 px-4">
                        {u.role === 'SUPERADMIN' ? (
                          <Badge className="bg-amber-500/20 text-amber-400 border border-amber-500/40 text-[10px] flex items-center gap-1 w-fit font-bold shadow-[0_0_8px_rgba(245,158,11,0.3)]">
                            <Crown className="w-3 h-3 text-amber-400" /> SUPERADMIN
                          </Badge>
                        ) : u.role === 'admin' ? (
                          <Badge className="bg-rose-500/20 text-rose-400 border border-rose-500/40 text-[10px] flex items-center gap-1 w-fit">
                            <Shield className="w-3 h-3" /> ADMIN
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="border-zinc-700 text-zinc-400 text-[10px] w-fit uppercase"
                          >
                            {u.role}
                          </Badge>
                        )}
                      </td>

                      {/* Status (ativo / desativado) */}
                      <td className="py-3.5 px-4">
                        {u.is_disabled ? (
                          <Badge className="bg-red-500/15 text-red-400 border-red-500/30 text-[10px] flex items-center gap-1 w-fit">
                            <UserX className="w-3 h-3" /> Desativado
                          </Badge>
                        ) : (
                          <Badge className="bg-emerald-500/10 text-emerald-400 border-emerald-500/30 text-[10px] flex items-center gap-1 w-fit">
                            <UserCheck className="w-3 h-3" /> Ativo
                          </Badge>
                        )}
                      </td>

                      {/* Número de Carreiras */}
                      <td className="py-3.5 px-4 text-center">
                        <Badge
                          variant="outline"
                          className="font-mono text-[11px] font-bold border-border/60 bg-black/40"
                        >
                          <Award className="w-3 h-3 mr-1 text-primary" />
                          {metrics?.careerCount ?? u.careersCount ?? 0}
                        </Badge>
                      </td>

                      {/* Primeiro Acesso */}
                      <td className="py-3.5 px-4 text-muted-foreground text-[11px]">
                        {formatShortDate(metrics?.firstAccessAt ?? u.created)}
                      </td>

                      {/* Último Acesso */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-[11px] ${
                              (metrics?.lastAccessAt ?? u.last_login_at)
                                ? 'text-white'
                                : 'text-zinc-500 italic'
                            }`}
                          >
                            {formatDate(metrics?.lastAccessAt ?? u.last_login_at)}
                          </span>
                        </div>
                      </td>

                      {/* Dias Ativos (ANLY-01) */}
                      <td className="py-3.5 px-4 text-center">
                        <span className="font-mono text-[11px] font-bold text-zinc-200">
                          {metrics?.activeDays ?? 0}
                        </span>
                      </td>

                      {/* Hoje (ANLY-01) */}
                      <td className="py-3.5 px-4 text-right">
                        <span className="font-mono text-[11px] text-emerald-400 font-semibold">
                          {formatPlayTime(metrics?.playTimeTodaySeconds ?? 0)}
                        </span>
                      </td>

                      {/* Tempo Total (ANLY-01) */}
                      <td className="py-3.5 px-4 text-right">
                        <span className="font-mono text-[11px] text-white font-bold">
                          {formatPlayTime(metrics?.playTimeTotalSeconds ?? 0)}
                        </span>
                      </td>

                      {/* Preferência (ANLY-01) */}
                      <td className="py-3.5 px-4 text-center">
                        {metrics?.preferredAccessPeriod &&
                        metrics.preferredAccessPeriod !== 'NONE' ? (
                          <Badge
                            variant="secondary"
                            className={`text-[10px] font-mono ${
                              metrics.preferredAccessPeriod === 'MORNING'
                                ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                                : metrics.preferredAccessPeriod === 'AFTERNOON'
                                  ? 'bg-blue-500/10 text-blue-400 border-blue-500/30'
                                  : 'bg-indigo-500/10 text-indigo-400 border-indigo-500/30'
                            }`}
                          >
                            {formatAccessPeriod(metrics.preferredAccessPeriod)}
                          </Badge>
                        ) : (
                          <span className="text-zinc-500 text-[11px]">-</span>
                        )}
                      </td>

                      {/* Ações */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {/* Alternar papel */}
                          {u.role !== 'SUPERADMIN' && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={isCurrent}
                              onClick={() => setRoleModalUser(u)}
                              className={`h-7 px-2 text-[10px] font-mono ${
                                u.role === 'admin'
                                  ? 'text-zinc-300 hover:text-white'
                                  : 'text-rose-400 border-rose-500/30 hover:bg-rose-500/10'
                              }`}
                              title={
                                isCurrent
                                  ? 'Não é possível alterar seu próprio papel'
                                  : u.role === 'admin'
                                    ? 'Rebaixar para Usuário Comum'
                                    : 'Promover para Administrador'
                              }
                            >
                              {u.role === 'admin' ? 'Tornar User' : 'Tornar Admin'}
                            </Button>
                          )}

                          {/* Alternar status (desativar / ativar) — SUPERADMIN protegido contra auto-bloqueio */}
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={isCurrent || u.role === 'SUPERADMIN'}
                            onClick={() => setDisableModalUser(u)}
                            className={`h-7 px-2 text-[10px] font-mono ${
                              u.is_disabled
                                ? 'text-emerald-400 border-emerald-500/40 hover:bg-emerald-500/10'
                                : 'text-red-400 border-red-500/30 hover:bg-red-500/10'
                            }`}
                            title={
                              isCurrent
                                ? 'Não é possível desativar sua própria conta'
                                : u.role === 'SUPERADMIN'
                                  ? 'Conta SUPERADMIN protegida'
                                  : u.is_disabled
                                    ? 'Reativar conta'
                                    : 'Desativar acesso'
                            }
                          >
                            {u.is_disabled ? 'Ativar' : 'Desativar'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL DE CONFIRMAÇÃO DE ALTERAÇÃO DE PAPEL */}
      <Dialog open={!!roleModalUser} onOpenChange={(open) => !open && setRoleModalUser(null)}>
        <DialogContent className="technical-panel max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-white">
              <ShieldAlert className="w-5 h-5 text-rose-500" /> Confirmar Alteração de Papel
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Você está prestes a modificar as permissões administrativas deste usuário no sistema.
            </DialogDescription>
          </DialogHeader>

          {roleModalUser && (
            <div className="space-y-3 py-2 text-xs font-mono">
              <div className="p-3 rounded-lg bg-black/40 border border-border/50 space-y-1">
                <p className="text-white font-bold">{roleModalUser.name}</p>
                <p className="text-muted-foreground text-[11px]">{roleModalUser.email}</p>
                <p className="text-[11px] pt-1 text-zinc-300">
                  Papel Atual:{' '}
                  <strong className="text-white uppercase">{roleModalUser.role}</strong> → Novo
                  Papel:{' '}
                  <strong className="text-rose-400 uppercase">
                    {roleModalUser.role === 'admin' ? 'user' : 'admin'}
                  </strong>
                </p>
              </div>

              {roleModalUser.role === 'user' ? (
                <p className="text-[11px] text-amber-300 bg-amber-500/10 p-2.5 rounded border border-amber-500/30">
                  Atenção: Ao conceder o papel <strong>ADMIN</strong>, este usuário terá acesso
                  total à rota <code>/adm</code>, aos catálogos base, gestão de outros usuários e
                  dados do sistema.
                </p>
              ) : (
                <p className="text-[11px] text-zinc-300 bg-zinc-800/40 p-2.5 rounded border border-border/40">
                  Ao remover o privilégio de <strong>ADMIN</strong>, o usuário perderá o acesso à
                  área administrativa e visualizará apenas os módulos de jogo comuns.
                </p>
              )}
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRoleModalUser(null)}
              disabled={roleActionLoading}
              className="text-xs font-mono"
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmRoleChange}
              disabled={roleActionLoading}
              className="bg-rose-600 hover:bg-rose-500 text-white text-xs font-mono font-bold"
            >
              {roleActionLoading ? 'Atualizando...' : 'Confirmar Alteração'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL DE CONFIRMAÇÃO DE ATIVAÇÃO / DESATIVAÇÃO */}
      <Dialog open={!!disableModalUser} onOpenChange={(open) => !open && setDisableModalUser(null)}>
        <DialogContent className="technical-panel max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-white">
              {disableModalUser?.is_disabled ? (
                <>
                  <UserCheck className="w-5 h-5 text-emerald-400" /> Reativar Acesso do Usuário
                </>
              ) : (
                <>
                  <UserX className="w-5 h-5 text-red-500" /> Desativar Acesso do Usuário
                </>
              )}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {disableModalUser?.is_disabled
                ? 'Permitir novamente que o usuário autentique e acesse o sistema.'
                : 'Impedir imediatamente que este usuário autentique e navegue no sistema.'}
            </DialogDescription>
          </DialogHeader>

          {disableModalUser && (
            <div className="space-y-3 py-2 text-xs font-mono">
              <div className="p-3 rounded-lg bg-black/40 border border-border/50 space-y-1">
                <p className="text-white font-bold">{disableModalUser.name}</p>
                <p className="text-muted-foreground text-[11px]">{disableModalUser.email}</p>
              </div>

              {!disableModalUser.is_disabled ? (
                <p className="text-[11px] text-red-300 bg-red-500/10 p-2.5 rounded border border-red-500/30">
                  O usuário continuará registrado no banco de dados, mas não conseguirá efetuar
                  login no paddock nem carregar sessões ativas.
                </p>
              ) : (
                <p className="text-[11px] text-emerald-300 bg-emerald-500/10 p-2.5 rounded border border-emerald-500/30">
                  A conta será reativada e o usuário voltará a ter permissão de login normal.
                </p>
              )}
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDisableModalUser(null)}
              disabled={disableActionLoading}
              className="text-xs font-mono"
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmToggleDisable}
              disabled={disableActionLoading}
              className={`text-xs font-mono font-bold ${
                disableModalUser?.is_disabled
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'bg-red-600 hover:bg-red-500 text-white'
              }`}
            >
              {disableActionLoading
                ? 'Processando...'
                : disableModalUser?.is_disabled
                  ? 'Confirmar Reativação'
                  : 'Confirmar Desativação'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
