import React, { useState, useEffect, useMemo, useCallback } from 'react'
import {
  Users,
  Search,
  Sparkles,
  Award,
  Clock,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Plus,
  RefreshCw,
  History,
  Info,
  DollarSign,
  UserCheck,
  TrendingUp,
  SlidersHorizontal,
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
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { toast } from 'sonner'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import { listAdminUsers, type UserRecord } from '@/services/userService'
import {
  listUserGrants,
  listGrantAuditLogs,
  grantAdministrativeBenefit,
  renewAdministrativeGrant,
  extendAdministrativeGrant,
  revokeAdministrativeGrant,
  getCommercialAdminMetrics,
  resolveUserEffectiveBenefit,
  type AdministrativeGrant,
  type GrantAuditLog,
  type BenefitType,
  type GrantOriginReason,
  type UserEffectiveBenefit,
  type CommercialAdminDashboardMetrics,
} from '@/services/commercialPlanService'

type FilterPlan = 'ALL' | 'FREE' | 'PREMIUM' | 'FOUNDER'
type FilterStatus = 'ALL' | 'ACTIVE' | 'REVOKED' | 'EXPIRED'
type FilterBenefitType = 'ALL' | 'COURTESY' | 'BETA_TESTER' | 'FOUNDER'

export function AdminCommercialBenefitsPanel() {
  const { user: currentAdmin } = useAuth()
  const [users, setUsers] = useState<UserRecord[]>([])
  const [grants, setGrants] = useState<AdministrativeGrant[]>([])
  const [auditLogs, setAuditLogs] = useState<GrantAuditLog[]>([])
  const [userBenefitsMap, setUserBenefitsMap] = useState<Record<string, UserEffectiveBenefit>>({})
  const [metrics, setMetrics] = useState<CommercialAdminDashboardMetrics | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  // Filtros
  const [search, setSearch] = useState('')
  const [filterPlan, setFilterPlan] = useState<FilterPlan>('ALL')
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('ALL')
  const [filterBenefitType, setFilterBenefitType] = useState<FilterBenefitType>('ALL')

  // Modais
  const [selectedUserForDossier, setSelectedUserForDossier] = useState<UserRecord | null>(null)
  const [selectedUserForGrant, setSelectedUserForGrant] = useState<UserRecord | null>(null)
  const [selectedGrantForRenewal, setSelectedGrantForRenewal] =
    useState<AdministrativeGrant | null>(null)
  const [selectedGrantForExtension, setSelectedGrantForExtension] =
    useState<AdministrativeGrant | null>(null)
  const [selectedGrantForRevoke, setSelectedGrantForRevoke] = useState<AdministrativeGrant | null>(
    null,
  )
  const [showHistoryModal, setShowHistoryModal] = useState(false)

  // Formulário de Nova Concessão
  const [grantBenefitType, setGrantBenefitType] = useState<BenefitType>('PREMIUM_COMPLETE')
  const [grantPeriodPreset, setGrantPeriodPreset] = useState<string>('30') // 7, 14, 30, 90, 180, 365, custom, unlimited
  const [grantStartsAtDate, setGrantStartsAtDate] = useState<string>(
    new Date().toISOString().slice(0, 10),
  )
  const [grantExpiresAtDate, setGrantExpiresAtDate] = useState<string>('')
  const [grantOriginReason, setGrantOriginReason] = useState<GrantOriginReason>('COURTESY')
  const [grantOriginDescription, setGrantOriginDescription] = useState<string>('')
  const [grantAdminNotes, setGrantAdminNotes] = useState<string>('')
  const [submittingGrant, setSubmittingGrant] = useState(false)

  // Formulário de Renovação
  const [renewDays, setRenewDays] = useState<number>(30)
  const [renewReason, setRenewReason] = useState<string>('')
  const [submittingRenew, setSubmittingRenew] = useState(false)

  // Formulário de Extensão
  const [extendMode, setExtendMode] = useState<'days' | 'custom' | 'unlimited'>('days')
  const [extendCustomDate, setExtendCustomDate] = useState<string>('')
  const [extendReason, setExtendReason] = useState<string>('')
  const [submittingExtend, setSubmittingExtend] = useState(false)

  // Formulário de Revogação
  const [revocationReason, setRevocationReason] = useState<string>('')
  const [submittingRevoke, setSubmittingRevoke] = useState(false)

  // Carregamento de dados inicial e atualização
  const loadData = useCallback(async () => {
    try {
      const usersData = await listAdminUsers()
      setUsers(usersData)

      const allGrantsData = await listUserGrants()
      setGrants(allGrantsData)

      const auditsData = await listGrantAuditLogs()
      setAuditLogs(auditsData)

      // Métricas e mapa de benefícios para cada usuário
      const metricsData = await getCommercialAdminMetrics(usersData)
      setMetrics(metricsData)

      const bMap: Record<string, UserEffectiveBenefit> = {}
      for (const u of usersData) {
        bMap[u.id] = await resolveUserEffectiveBenefit(u.id)
      }
      setUserBenefitsMap(bMap)
    } catch (err) {
      console.error(err)
      toast.error('Erro ao carregar dados de benefícios comerciais')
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
    toast.success('Benefícios e indicadores comerciais atualizados')
  }

  // Atualizar data de vencimento calculada automaticamente
  useEffect(() => {
    if (!grantStartsAtDate) return
    const startDate = new Date(grantStartsAtDate)

    if (grantPeriodPreset === 'unlimited') {
      setGrantExpiresAtDate('')
    } else if (grantPeriodPreset === 'custom') {
      // Mantém data personalizada digitada pelo usuário
    } else {
      const days = parseInt(grantPeriodPreset, 10)
      if (!isNaN(days)) {
        const calculated = new Date(startDate.getTime() + days * 24 * 60 * 60 * 1000)
        setGrantExpiresAtDate(calculated.toISOString().slice(0, 10))
      }
    }
  }, [grantPeriodPreset, grantStartsAtDate])

  // Filtragem da tabela de jogadores
  const filteredUsers = useMemo(() => {
    const term = search.trim().toLowerCase()

    return users.filter((u) => {
      // 1. Busca textual
      if (term && !u.name.toLowerCase().includes(term) && !u.email.toLowerCase().includes(term)) {
        return false
      }

      const benefit = userBenefitsMap[u.id]
      const plan = benefit?.effectivePlan || 'FREE'

      // 2. Filtro de plano
      if (filterPlan !== 'ALL' && plan !== filterPlan) {
        return false
      }

      // 3. Filtro de tipo de benefício
      if (filterBenefitType === 'COURTESY' && !benefit?.hasActiveCourtesy) {
        return false
      }
      if (filterBenefitType === 'BETA_TESTER' && !benefit?.isBetaTester) {
        return false
      }
      if (filterBenefitType === 'FOUNDER' && !benefit?.isFounder) {
        return false
      }

      // 4. Filtro de status de concessão
      if (filterStatus !== 'ALL') {
        const userGrants = grants.filter((g) => g.user_id === u.id)
        if (filterStatus === 'ACTIVE') {
          const hasActive = userGrants.some((g) => g.status === 'ACTIVE')
          if (!hasActive) return false
        } else if (filterStatus === 'REVOKED') {
          const hasRevoked = userGrants.some((g) => g.status === 'REVOKED')
          if (!hasRevoked) return false
        } else if (filterStatus === 'EXPIRED') {
          const hasExpired = userGrants.some((g) => {
            const hasNoExp = Boolean(g.has_no_expiration)
            const exp = g.expires_at
            return !hasNoExp && exp && new Date(exp) < new Date()
          })
          if (!hasExpired) return false
        }
      }

      return true
    })
  }, [users, search, filterPlan, filterStatus, filterBenefitType, userBenefitsMap, grants])

  // Abertura do modal de concessão para usuário específico
  const handleOpenGrantModal = (targetUser: UserRecord) => {
    setSelectedUserForGrant(targetUser)
    setGrantBenefitType('PREMIUM_COMPLETE')
    setGrantPeriodPreset('30')
    setGrantStartsAtDate(new Date().toISOString().slice(0, 10))
    setGrantOriginReason('COURTESY')
    setGrantOriginDescription('')
    setGrantAdminNotes('')
  }

  // Confirmar Concessão
  const handleConfirmGrant = async () => {
    if (!selectedUserForGrant || !currentAdmin) return

    setSubmittingGrant(true)
    try {
      const isUnlimited = grantPeriodPreset === 'unlimited'
      const durationDays = isUnlimited ? 'unlimited' : parseInt(grantPeriodPreset, 10)

      await grantAdministrativeBenefit({
        userId: selectedUserForGrant.id,
        benefitType: grantBenefitType,
        originReason: grantOriginReason,
        originDescription: grantOriginDescription,
        durationDays: durationDays as number | 'unlimited',
        startsAtIso: new Date(grantStartsAtDate).toISOString(),
        customExpiresAtIso:
          grantPeriodPreset === 'custom' && grantExpiresAtDate
            ? new Date(grantExpiresAtDate).toISOString()
            : undefined,
        adminNotes: grantAdminNotes,
        adminUserId: currentAdmin.id,
        adminUserName: currentAdmin.name || currentAdmin.email,
        idempotencyKey: `grant_${selectedUserForGrant.id}_${Date.now()}`,
      })

      toast.success(`Benefício Premium concedido com sucesso para ${selectedUserForGrant.name}!`)
      setSelectedUserForGrant(null)
      await loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao conceder benefício'
      toast.error(msg)
    } finally {
      setSubmittingGrant(false)
    }
  }

  // Confirmar Renovação
  const handleConfirmRenew = async () => {
    if (!selectedGrantForRenewal || !currentAdmin) return

    setSubmittingRenew(true)
    try {
      await renewAdministrativeGrant(
        selectedGrantForRenewal.id,
        renewDays,
        currentAdmin.id,
        currentAdmin.name || currentAdmin.email,
        renewReason,
      )
      toast.success('Benefício renovado com sucesso!')
      setSelectedGrantForRenewal(null)
      await loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao renovar benefício'
      toast.error(msg)
    } finally {
      setSubmittingRenew(false)
    }
  }

  // Confirmar Extensão
  const handleConfirmExtend = async () => {
    if (!selectedGrantForExtension || !currentAdmin) return

    setSubmittingExtend(true)
    try {
      let targetExpiry: string | 'unlimited'
      if (extendMode === 'unlimited') {
        targetExpiry = 'unlimited'
      } else {
        if (!extendCustomDate) throw new Error('Selecione a nova data de vencimento')
        targetExpiry = new Date(extendCustomDate).toISOString()
      }

      await extendAdministrativeGrant(
        selectedGrantForExtension.id,
        targetExpiry,
        currentAdmin.id,
        currentAdmin.name || currentAdmin.email,
        extendReason,
      )
      toast.success('Validade do benefício estendida com sucesso!')
      setSelectedGrantForExtension(null)
      await loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao estender validade'
      toast.error(msg)
    } finally {
      setSubmittingExtend(false)
    }
  }

  // Confirmar Revogação
  const handleConfirmRevoke = async () => {
    if (!selectedGrantForRevoke || !currentAdmin) return

    setSubmittingRevoke(true)
    try {
      await revokeAdministrativeGrant(
        selectedGrantForRevoke.id,
        revocationReason,
        currentAdmin.id,
        currentAdmin.name || currentAdmin.email,
      )
      toast.success('Concessão revogada imediatamente.')
      setSelectedGrantForRevoke(null)
      setRevocationReason('')
      await loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao revogar concessão'
      toast.error(msg)
    } finally {
      setSubmittingRevoke(false)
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

  const formatDateTime = (isoString?: string) => {
    if (!isoString) return '-'
    const d = new Date(isoString)
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  // Concessões e auditorias do jogador selecionado para o dossiê
  const dossierGrants = useMemo(() => {
    if (!selectedUserForDossier) return []
    return grants.filter((g) => g.user_id === selectedUserForDossier.id)
  }, [selectedUserForDossier, grants])

  const dossierAudits = useMemo(() => {
    if (!selectedUserForDossier) return []
    return auditLogs.filter((a) => a.user_id === selectedUserForDossier.id)
  }, [selectedUserForDossier, auditLogs])

  return (
    <div className="space-y-6 animate-in fade-in">
      {/* 1. CARDS DE INDICADORES COMERCIAIS REAIS */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
        <Card className="bg-card/60 border-border/50 backdrop-blur">
          <CardHeader className="p-3.5 pb-1">
            <CardDescription className="text-[11px] font-mono text-muted-foreground uppercase flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-primary" /> Total Jogadores
            </CardDescription>
            <CardTitle className="text-2xl font-black font-mono text-white">
              {metrics?.totalUsers ?? users.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3.5 pt-1 text-[11px] text-muted-foreground flex justify-between">
            <span>Free: {metrics?.freeUsers ?? 0}</span>
            <span className="text-rose-400 font-bold">Premium: {metrics?.premiumUsers ?? 0}</span>
          </CardContent>
        </Card>

        <Card className="bg-card/60 border-border/50 backdrop-blur">
          <CardHeader className="p-3.5 pb-1">
            <CardDescription className="text-[11px] font-mono text-muted-foreground uppercase flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" /> Por Cortesia
            </CardDescription>
            <CardTitle className="text-2xl font-black font-mono text-amber-400">
              {metrics?.courtesyPremiumUsers ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3.5 pt-1 text-[11px] text-muted-foreground">
            Benefícios ativos gratuitos
          </CardContent>
        </Card>

        <Card className="bg-card/60 border-border/50 backdrop-blur">
          <CardHeader className="p-3.5 pb-1">
            <CardDescription className="text-[11px] font-mono text-muted-foreground uppercase flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5 text-blue-400" /> Beta Testers
            </CardDescription>
            <CardTitle className="text-2xl font-black font-mono text-blue-400">
              {metrics?.betaTesterUsers ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3.5 pt-1 text-[11px] text-muted-foreground">
            Fundadores: {metrics?.founderUsers ?? 0}
          </CardContent>
        </Card>

        <Card className="bg-card/60 border-border/50 backdrop-blur">
          <CardHeader className="p-3.5 pb-1">
            <CardDescription className="text-[11px] font-mono text-muted-foreground uppercase flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-rose-400" /> Próx. Vencimento
            </CardDescription>
            <CardTitle className="text-2xl font-black font-mono text-rose-400">
              {metrics?.expiringIn7DaysCount ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3.5 pt-1 text-[11px] text-muted-foreground">
            Vencem nos próximos 7 dias
          </CardContent>
        </Card>

        <Card className="bg-card/60 border-border/50 backdrop-blur">
          <CardHeader className="p-3.5 pb-1">
            <CardDescription className="text-[11px] font-mono text-muted-foreground uppercase flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-emerald-400" /> Novos (7d)
            </CardDescription>
            <CardTitle className="text-2xl font-black font-mono text-emerald-400">
              +{metrics?.newSignupsLast7Days ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3.5 pt-1 text-[11px] text-muted-foreground">
            Ativos 30d: {metrics?.activeUsers30Days ?? 0}
          </CardContent>
        </Card>

        <Card className="bg-card/60 border-border/50 backdrop-blur">
          <CardHeader className="p-3.5 pb-1">
            <CardDescription className="text-[11px] font-mono text-muted-foreground uppercase flex items-center gap-1.5">
              <DollarSign className="w-3.5 h-3.5 text-zinc-400" /> Receita Gateway
            </CardDescription>
            <CardTitle className="text-xl font-black font-mono text-zinc-300">R$ 0,00</CardTitle>
          </CardHeader>
          <CardContent className="p-3.5 pt-1 text-[10px] text-muted-foreground">
            Integração APEX-03 pendente
          </CardContent>
        </Card>
      </div>

      {/* 2. BARRA DE FILTROS E CONTROLES */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Buscar por nome ou e-mail..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-black/40 border-border/60 text-xs font-mono"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Filtro de Plano */}
          <Select value={filterPlan} onValueChange={(v) => setFilterPlan(v as FilterPlan)}>
            <SelectTrigger className="w-[125px] h-8 text-xs font-mono bg-black/40 border-border/60">
              <SelectValue placeholder="Plano" />
            </SelectTrigger>
            <SelectContent className="bg-black/90 border-border/60 text-xs font-mono">
              <SelectItem value="ALL">Todos Planos</SelectItem>
              <SelectItem value="FREE">Free</SelectItem>
              <SelectItem value="PREMIUM">Premium</SelectItem>
              <SelectItem value="FOUNDER">Fundador</SelectItem>
            </SelectContent>
          </Select>

          {/* Filtro de Tipo de Benefício */}
          <Select
            value={filterBenefitType}
            onValueChange={(v) => setFilterBenefitType(v as FilterBenefitType)}
          >
            <SelectTrigger className="w-[140px] h-8 text-xs font-mono bg-black/40 border-border/60">
              <SelectValue placeholder="Origem" />
            </SelectTrigger>
            <SelectContent className="bg-black/90 border-border/60 text-xs font-mono">
              <SelectItem value="ALL">Todas Origens</SelectItem>
              <SelectItem value="COURTESY">Cortesia</SelectItem>
              <SelectItem value="BETA_TESTER">Beta Tester</SelectItem>
              <SelectItem value="FOUNDER">Fundador</SelectItem>
            </SelectContent>
          </Select>

          {/* Filtro de Status */}
          <Select value={filterStatus} onValueChange={(v) => setFilterStatus(v as FilterStatus)}>
            <SelectTrigger className="w-[130px] h-8 text-xs font-mono bg-black/40 border-border/60">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent className="bg-black/90 border-border/60 text-xs font-mono">
              <SelectItem value="ALL">Todos Status</SelectItem>
              <SelectItem value="ACTIVE">Ativos</SelectItem>
              <SelectItem value="EXPIRED">Vencidos</SelectItem>
              <SelectItem value="REVOKED">Revogados</SelectItem>
            </SelectContent>
          </Select>

          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing || loading}
            className="h-8 text-xs font-mono gap-1.5"
            title="Atualizar lista"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
        </div>
      </div>

      {/* 3. TABELA DE JOGADORES COM BENEFÍCIOS */}
      <div className="rounded-xl border border-border/60 bg-card/60 backdrop-blur overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-black/50 border-b border-border/50 text-[11px] text-muted-foreground uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Jogador</th>
                <th className="py-3 px-4">Plano Efetivo</th>
                <th className="py-3 px-4">Origem do Benefício</th>
                <th className="py-3 px-4">Validade / Vencimento</th>
                <th className="py-3 px-4 text-center">Carreiras</th>
                <th className="py-3 px-4">Cadastro</th>
                <th className="py-3 px-4 text-right">Ações Administrativas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/30">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-muted-foreground">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-primary" />
                    Carregando jogadores e benefícios...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted-foreground">
                    Nenhum jogador encontrado com os filtros selecionados.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const benefit = userBenefitsMap[u.id]
                  const effectivePlan = benefit?.effectivePlan || 'FREE'
                  const isPremium = effectivePlan === 'PREMIUM'
                  const activeCourtesy = benefit?.courtesyDetails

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
                    <tr key={u.id} className="hover:bg-white/[0.02] transition-colors">
                      {/* Jogador */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <Avatar className="w-8 h-8 border border-border/50">
                            <AvatarImage src={avatarUrl} />
                            <AvatarFallback className="bg-black/60 text-[10px] font-bold">
                              {u.name.slice(0, 2).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <span className="font-bold text-white truncate block">{u.name}</span>
                            <span className="text-[10px] text-muted-foreground block truncate">
                              {u.email}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Plano Efetivo */}
                      <td className="py-3.5 px-4">
                        {isPremium ? (
                          <Badge className="bg-rose-500/20 text-rose-400 border border-rose-500/40 text-[10px] flex items-center gap-1 w-fit">
                            <Sparkles className="w-3 h-3" /> PREMIUM
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="border-zinc-700 text-zinc-400 text-[10px] w-fit"
                          >
                            FREE
                          </Badge>
                        )}
                      </td>

                      {/* Origem do Benefício */}
                      <td className="py-3.5 px-4">
                        {activeCourtesy ? (
                          <div className="space-y-0.5">
                            <Badge className="bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[9px] px-1.5 py-0">
                              Cortesia ({activeCourtesy.originReason})
                            </Badge>
                            {activeCourtesy.grantedByName && (
                              <span className="text-[10px] text-muted-foreground block">
                                por {activeCourtesy.grantedByName}
                              </span>
                            )}
                          </div>
                        ) : benefit?.hasPaidSubscription ? (
                          <Badge className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[9px]">
                            Assinatura Paga
                          </Badge>
                        ) : (
                          <span className="text-zinc-500 text-[11px]">Padrão da Conta</span>
                        )}
                      </td>

                      {/* Validade / Vencimento */}
                      <td className="py-3.5 px-4">
                        {activeCourtesy ? (
                          activeCourtesy.hasNoExpiration ? (
                            <span className="text-emerald-400 text-[11px] font-bold">
                              Sem vencimento (Especial)
                            </span>
                          ) : (
                            <div className="space-y-0.5">
                              <span className="text-white text-[11px]">
                                Até {formatShortDate(activeCourtesy.expiresAt)}
                              </span>
                              {activeCourtesy.expiresAt && (
                                <span className="text-[10px] text-muted-foreground block">
                                  Início: {formatShortDate(activeCourtesy.startsAt)}
                                </span>
                              )}
                            </div>
                          )
                        ) : (
                          <span className="text-zinc-500 text-[11px]">-</span>
                        )}
                      </td>

                      {/* Carreiras (usadas / limite) */}
                      <td className="py-3.5 px-4 text-center">
                        <Badge
                          variant="outline"
                          className="font-mono text-[11px] font-bold border-border/60 bg-black/40"
                        >
                          <Award className="w-3 h-3 mr-1 text-primary" />
                          {u.careersCount ?? 0} / {benefit?.maxCareers ?? 1}
                        </Badge>
                      </td>

                      {/* Cadastro */}
                      <td className="py-3.5 px-4 text-muted-foreground text-[11px]">
                        {formatShortDate(u.created)}
                      </td>

                      {/* Ações */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {/* Ficha / Dossiê */}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setSelectedUserForDossier(u)}
                            className="h-7 px-2 text-[10px] font-mono border-border/60 text-zinc-300 hover:text-white"
                            title="Abrir Ficha do Jogador"
                          >
                            <Info className="w-3 h-3 mr-1" /> Ficha
                          </Button>

                          {/* Conceder Benefício */}
                          <Button
                            size="sm"
                            onClick={() => handleOpenGrantModal(u)}
                            className="h-7 px-2 text-[10px] font-mono bg-primary hover:bg-primary/90 text-primary-foreground font-bold"
                            title="Conceder benefício administrativo gratuito"
                          >
                            <Plus className="w-3 h-3 mr-1" /> Conceder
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

      {/* MODAL 1: FORMULÁRIO DE CONCESSÃO DE BENEFÍCIO */}
      <Dialog
        open={!!selectedUserForGrant}
        onOpenChange={(open) => !open && setSelectedUserForGrant(null)}
      >
        <DialogContent className="technical-panel max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-white">
              <Sparkles className="w-5 h-5 text-primary" /> Conceder Benefício Premium
              Administrativo
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Ativa todos os benefícios funcionais do plano Premium sem exigir pagamento, checkout
              ou cobrança.
            </DialogDescription>
          </DialogHeader>

          {selectedUserForGrant && (
            <div className="space-y-4 py-2 text-xs font-mono">
              {/* Usuário Selecionado */}
              <div className="p-3 rounded-lg bg-black/40 border border-border/50 flex items-center justify-between">
                <div>
                  <p className="text-white font-bold">{selectedUserForGrant.name}</p>
                  <p className="text-muted-foreground text-[11px]">{selectedUserForGrant.email}</p>
                </div>
                <Badge variant="outline" className="text-[10px]">
                  ID: {selectedUserForGrant.id}
                </Badge>
              </div>

              {/* Tipo de Benefício */}
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Modalidade do Benefício</Label>
                <Select
                  value={grantBenefitType}
                  onValueChange={(v) => setGrantBenefitType(v as BenefitType)}
                >
                  <SelectTrigger className="bg-black/50 border-border/60 font-mono text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-black/90 border-border/60 text-xs font-mono">
                    <SelectItem value="PREMIUM_COMPLETE">
                      Premium Completo (Todos os Recursos)
                    </SelectItem>
                    <SelectItem value="PREMIUM_FOUNDER">Premium Promocional Fundador</SelectItem>
                    <SelectItem value="PREMIUM_BETA_TESTER">Premium Beta Tester</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-[10px] text-zinc-400">
                  Nota: Todas as opções concedem o mesmo conjunto funcional de 5 carreiras e
                  ferramentas de universo.
                </p>
              </div>

              {/* Período de Validade */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Duração / Validade</Label>
                  <Select value={grantPeriodPreset} onValueChange={setGrantPeriodPreset}>
                    <SelectTrigger className="bg-black/50 border-border/60 font-mono text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-black/90 border-border/60 text-xs font-mono">
                      <SelectItem value="7">7 dias (Degustação)</SelectItem>
                      <SelectItem value="14">14 dias (Beta Tester Padrão)</SelectItem>
                      <SelectItem value="30">30 dias (1 Mês)</SelectItem>
                      <SelectItem value="90">90 dias (3 Meses)</SelectItem>
                      <SelectItem value="180">180 dias (Semestral)</SelectItem>
                      <SelectItem value="365">365 dias (1 Ano)</SelectItem>
                      <SelectItem value="custom">Personalizado (Datas)</SelectItem>
                      <SelectItem value="unlimited">Sem Vencimento (Operação Especial)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Data de Início</Label>
                  <Input
                    type="date"
                    value={grantStartsAtDate}
                    onChange={(e) => setGrantStartsAtDate(e.target.value)}
                    className="bg-black/50 border-border/60 text-xs font-mono"
                  />
                </div>
              </div>

              {/* Data de Vencimento Personalizada */}
              {grantPeriodPreset === 'custom' ? (
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">
                    Data de Vencimento Específica
                  </Label>
                  <Input
                    type="date"
                    value={grantExpiresAtDate}
                    onChange={(e) => setGrantExpiresAtDate(e.target.value)}
                    className="bg-black/50 border-border/60 text-xs font-mono"
                  />
                </div>
              ) : grantPeriodPreset === 'unlimited' ? (
                <div className="p-2.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px]">
                  <strong>Atenção:</strong> Concessões sem vencimento exigem confirmação reforçada e
                  justificativa administrativa obrigatória.
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  Vencimento calculado:{' '}
                  <strong className="text-white">
                    {grantExpiresAtDate ? formatShortDate(grantExpiresAtDate) : '-'}
                  </strong>
                </p>
              )}

              {/* Motivo da Concessão */}
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Motivo da Concessão</Label>
                <Select
                  value={grantOriginReason}
                  onValueChange={(v) => setGrantOriginReason(v as GrantOriginReason)}
                >
                  <SelectTrigger className="bg-black/50 border-border/60 font-mono text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-black/90 border-border/60 text-xs font-mono">
                    <SelectItem value="BETA_TESTER">Beta Tester</SelectItem>
                    <SelectItem value="COURTESY">Cortesia</SelectItem>
                    <SelectItem value="MARKETING">Divulgação / Campanha</SelectItem>
                    <SelectItem value="PARTNERSHIP">Influenciador / Parceria</SelectItem>
                    <SelectItem value="FOUNDER">Fundador</SelectItem>
                    <SelectItem value="INTERNAL_TEST">Testes Internos</SelectItem>
                    <SelectItem value="OTHER">Outro</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Descrição adicional / Observação */}
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Observação Administrativa {grantPeriodPreset === 'unlimited' && '(Obrigatória)'}
                </Label>
                <Textarea
                  placeholder="Justificativa ou notas administrativas da liberação..."
                  value={grantAdminNotes}
                  onChange={(e) => setGrantAdminNotes(e.target.value)}
                  className="bg-black/50 border-border/60 text-xs font-mono min-h-[60px]"
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelectedUserForGrant(null)}
              disabled={submittingGrant}
              className="text-xs font-mono"
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmGrant}
              disabled={submittingGrant}
              className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-mono font-bold"
            >
              {submittingGrant ? 'Concedendo...' : 'Confirmar Concessão'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL 2: FICHA DO JOGADOR (HISTÓRICO, BENEFÍCIOS E AUDITORIA) */}
      <Dialog
        open={!!selectedUserForDossier}
        onOpenChange={(open) => !open && setSelectedUserForDossier(null)}
      >
        <DialogContent className="technical-panel max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-white">
              <UserCheck className="w-5 h-5 text-primary" /> Ficha do Jogador — Benefícios e Planos
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Histórico completo de concessões, intervenções administrativas e direitos vigentes.
            </DialogDescription>
          </DialogHeader>

          {selectedUserForDossier && (
            <div className="space-y-5 py-2 text-xs font-mono">
              {/* Cabeçalho do Jogador */}
              <div className="p-4 rounded-xl bg-black/40 border border-border/50 grid grid-cols-2 md:grid-cols-4 gap-3">
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase block">Nome</span>
                  <strong className="text-white">{selectedUserForDossier.name}</strong>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase block">E-mail</span>
                  <span className="text-zinc-300 truncate block">
                    {selectedUserForDossier.email}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase block">
                    Cadastro
                  </span>
                  <span className="text-zinc-300">
                    {formatShortDate(selectedUserForDossier.created)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase block">
                    Função ADM
                  </span>
                  <Badge variant="outline" className="text-[9px]">
                    {selectedUserForDossier.role.toUpperCase()}
                  </Badge>
                </div>
              </div>

              {/* Status do Benefício Efetivo */}
              {(() => {
                const b = userBenefitsMap[selectedUserForDossier.id]
                return (
                  <div className="p-3.5 rounded-xl border border-primary/30 bg-primary/5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white flex items-center gap-1.5">
                        <Sparkles className="w-4 h-4 text-primary" /> Benefício Efetivo Atual
                      </span>
                      <Badge className="bg-primary text-primary-foreground font-mono">
                        {b?.effectivePlan || 'FREE'} (Cota: {b?.maxCareers || 1} Carreiras)
                      </Badge>
                    </div>
                    <p className="text-[11px] text-zinc-300">{b?.playerNotice}</p>
                  </div>
                )
              })()}

              {/* Lista de Concessões Administrativas */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-white uppercase text-[11px] flex items-center gap-1.5">
                    <Award className="w-3.5 h-3.5 text-amber-400" /> Concessões Administrativas (
                    {dossierGrants.length})
                  </h4>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const u = selectedUserForDossier
                      setSelectedUserForDossier(null)
                      handleOpenGrantModal(u)
                    }}
                    className="h-6 text-[10px] font-mono gap-1"
                  >
                    <Plus className="w-3 h-3" /> Nova Concessão
                  </Button>
                </div>

                {dossierGrants.length === 0 ? (
                  <p className="p-4 text-center rounded bg-black/20 text-muted-foreground text-[11px]">
                    Nenhuma concessão administrativa registrada para este jogador.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {dossierGrants.map((g) => {
                      const isRevoked = g.status === 'REVOKED'
                      const isExpired =
                        !g.has_no_expiration && g.expires_at && new Date(g.expires_at) < new Date()
                      const isActive = g.status === 'ACTIVE' && !isExpired

                      return (
                        <div
                          key={g.id}
                          className="p-3 rounded-lg border border-border/40 bg-black/30 flex flex-col md:flex-row items-start md:items-center justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Badge
                                className={`text-[9px] ${
                                  isActive
                                    ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                                    : isRevoked
                                      ? 'bg-red-500/20 text-red-400 border-red-500/30'
                                      : 'bg-zinc-700 text-zinc-400'
                                }`}
                              >
                                {isActive ? 'VIGENTE' : isRevoked ? 'REVOGADA' : 'EXPIRADA'}
                              </Badge>
                              <span className="font-bold text-white text-[11px]">
                                {g.benefit_type}
                              </span>
                              <span className="text-[10px] text-muted-foreground">
                                Motivo: {g.origin_reason}
                              </span>
                            </div>
                            <p className="text-[10px] text-zinc-400">
                              Validade:{' '}
                              {g.has_no_expiration
                                ? 'Sem vencimento'
                                : `${formatShortDate(g.starts_at)} até ${formatShortDate(g.expires_at)}`}
                              {g.granted_by_name && ` · Concedido por ${g.granted_by_name}`}
                            </p>
                            {g.admin_notes && (
                              <p className="text-[10px] text-zinc-500 italic truncate max-w-md">
                                &quot;{g.admin_notes}&quot;
                              </p>
                            )}
                          </div>

                          {/* Ações por Concessão */}
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isActive && (
                              <>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setSelectedGrantForRenewal(g)}
                                  className="h-6 px-2 text-[9px] font-mono text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10"
                                >
                                  Renovar
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setSelectedGrantForExtension(g)}
                                  className="h-6 px-2 text-[9px] font-mono text-blue-400 border-blue-500/30 hover:bg-blue-500/10"
                                >
                                  Estender
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setSelectedGrantForRevoke(g)}
                                  className="h-6 px-2 text-[9px] font-mono text-rose-400 border-rose-500/30 hover:bg-rose-500/10"
                                >
                                  Revogar
                                </Button>
                              </>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Histórico de Intervenções Administrativas / Auditoria */}
              <div className="space-y-2 pt-2 border-t border-border/30">
                <h4 className="font-bold text-white uppercase text-[11px] flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-zinc-400" /> Histórico de Intervenções e
                  Auditoria ({dossierAudits.length})
                </h4>

                {dossierAudits.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground italic">
                    Nenhuma intervenção registrada no log de auditoria para este jogador.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {dossierAudits.map((a) => (
                      <div
                        key={a.id}
                        className="p-2 rounded bg-black/20 border border-border/30 flex items-center justify-between text-[10px]"
                      >
                        <div>
                          <Badge variant="outline" className="text-[8px] mr-1.5">
                            {a.action}
                          </Badge>
                          <span className="text-zinc-300">
                            {a.performed_by_name ? `por ${a.performed_by_name}: ` : ''}
                            {a.reason || 'Operação registrada'}
                          </span>
                        </div>
                        <span className="text-muted-foreground">{formatDateTime(a.created)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelectedUserForDossier(null)}
              className="text-xs font-mono"
            >
              Fechar Ficha
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL 3: RENOVAÇÃO DE BENEFÍCIO */}
      <Dialog
        open={!!selectedGrantForRenewal}
        onOpenChange={(open) => !open && setSelectedGrantForRenewal(null)}
      >
        <DialogContent className="technical-panel max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-white">
              <RefreshCw className="w-5 h-5 text-emerald-400" /> Renovar Concessão de Benefício
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Restaura e soma dias adicionais à validade atual sem corromper ou reconstruir dados do
              jogador.
            </DialogDescription>
          </DialogHeader>

          {selectedGrantForRenewal && (
            <div className="space-y-3 py-2 text-xs font-mono">
              <div className="p-3 rounded bg-black/40 border border-border/50 space-y-1">
                <p className="text-white font-bold">{selectedGrantForRenewal.benefit_type}</p>
                <p className="text-muted-foreground text-[11px]">
                  Vencimento atual: {formatShortDate(selectedGrantForRenewal.expires_at)}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Adicionar Prazo</Label>
                <Select
                  value={String(renewDays)}
                  onValueChange={(v) => setRenewDays(parseInt(v, 10))}
                >
                  <SelectTrigger className="bg-black/50 border-border/60 font-mono text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-black/90 border-border/60 text-xs font-mono">
                    <SelectItem value="7">+7 dias</SelectItem>
                    <SelectItem value="14">+14 dias</SelectItem>
                    <SelectItem value="30">+30 dias (1 Mês)</SelectItem>
                    <SelectItem value="90">+90 dias (3 Meses)</SelectItem>
                    <SelectItem value="180">+180 dias</SelectItem>
                    <SelectItem value="365">+365 dias (1 Ano)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Motivo da Renovação</Label>
                <Input
                  placeholder="Ex: Extensão para segunda fase do campeonato..."
                  value={renewReason}
                  onChange={(e) => setRenewReason(e.target.value)}
                  className="bg-black/50 border-border/60 text-xs font-mono"
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelectedGrantForRenewal(null)}
              disabled={submittingRenew}
              className="text-xs font-mono"
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmRenew}
              disabled={submittingRenew}
              className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-bold"
            >
              {submittingRenew ? 'Renovando...' : 'Confirmar Renovação'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL 4: ESTENDER VALIDADE */}
      <Dialog
        open={!!selectedGrantForExtension}
        onOpenChange={(open) => !open && setSelectedGrantForExtension(null)}
      >
        <DialogContent className="technical-panel max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-white">
              <Calendar className="w-5 h-5 text-blue-400" /> Estender Validade do Benefício
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Define uma nova data limite final ou modalidade sem vencimento.
            </DialogDescription>
          </DialogHeader>

          {selectedGrantForExtension && (
            <div className="space-y-3 py-2 text-xs font-mono">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Modalidade de Extensão</Label>
                <Select
                  value={extendMode}
                  onValueChange={(v) => setExtendMode(v as 'days' | 'custom' | 'unlimited')}
                >
                  <SelectTrigger className="bg-black/50 border-border/60 font-mono text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-black/90 border-border/60 text-xs font-mono">
                    <SelectItem value="days">Data Específica</SelectItem>
                    <SelectItem value="unlimited">Sem Vencimento</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {extendMode !== 'unlimited' && (
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Nova Data de Vencimento</Label>
                  <Input
                    type="date"
                    value={extendCustomDate}
                    onChange={(e) => setExtendCustomDate(e.target.value)}
                    className="bg-black/50 border-border/60 text-xs font-mono"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Justificativa</Label>
                <Input
                  placeholder="Justificativa da alteração..."
                  value={extendReason}
                  onChange={(e) => setExtendReason(e.target.value)}
                  className="bg-black/50 border-border/60 text-xs font-mono"
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelectedGrantForExtension(null)}
              disabled={submittingExtend}
              className="text-xs font-mono"
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmExtend}
              disabled={submittingExtend}
              className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-mono font-bold"
            >
              {submittingExtend ? 'Salvando...' : 'Salvar Nova Validade'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL 5: REVOGAÇÃO DE BENEFÍCIO COM JUSTIFICATIVA OBRIGATÓRIA */}
      <Dialog
        open={!!selectedGrantForRevoke}
        onOpenChange={(open) => !open && setSelectedGrantForRevoke(null)}
      >
        <DialogContent className="technical-panel max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-400">
              <AlertTriangle className="w-5 h-5 text-rose-500" /> Revogar Concessão de Benefício
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Revogação imediata. Preserva dados esportivos, histórico e carreiras existentes do
              jogador.
            </DialogDescription>
          </DialogHeader>

          {selectedGrantForRevoke && (
            <div className="space-y-3 py-2 text-xs font-mono">
              <div className="p-3 rounded bg-red-500/10 border border-red-500/30 text-red-300 text-[11px] space-y-1">
                <p className="font-bold">Aviso de Revogação Imediata</p>
                <p>
                  O jogador perderá imediatamente os privilégios desta concessão. Se não possuir
                  outro benefício ativo ou assinatura válida, retornará aos direitos Free (limite de
                  1 carreira para novas criações).
                </p>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Justificativa Obrigatória da Revogação
                </Label>
                <Textarea
                  placeholder="Descreva detalhadamente o motivo da revogação..."
                  value={revocationReason}
                  onChange={(e) => setRevocationReason(e.target.value)}
                  className="bg-black/50 border-border/60 text-xs font-mono min-h-[70px]"
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelectedGrantForRevoke(null)}
              disabled={submittingRevoke}
              className="text-xs font-mono"
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmRevoke}
              disabled={submittingRevoke || revocationReason.trim().length < 3}
              className="bg-rose-600 hover:bg-rose-500 text-white text-xs font-mono font-bold"
            >
              {submittingRevoke ? 'Revogando...' : 'Confirmar Revogação'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
