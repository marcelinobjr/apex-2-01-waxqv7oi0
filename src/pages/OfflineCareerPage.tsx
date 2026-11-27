import { useEffect, useState, useCallback } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Calendar,
  Clock,
  Database,
  Flag,
  HardDrive,
  Info,
  ShieldCheck,
  ShieldAlert,
  Users,
  WifiOff,
  AlertTriangle,
  ArrowLeft,
  FileText,
  Play,
  Layers,
  Sparkles,
  Edit2,
  Check,
  X,
  Trophy,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/hooks/use-toast'
import { offlineViewService, type OfflineCareerProjection } from '@/services/offlineViewService'
import { offlineMutationService } from '@/services/offlineMutationService'
import {
  offlinePracticeService,
  type OfflinePracticeContext,
} from '@/services/offlinePracticeService'
import { OfflinePracticeModal } from '@/components/weekend/OfflinePracticeModal'
import { OfflineQualifyingModal } from '@/components/weekend/OfflineQualifyingModal'
import { OfflineSprintModal } from '@/components/weekend/OfflineSprintModal'
import { OfflineGpModal } from '@/components/weekend/OfflineGpModal'
import {
  offlineQualifyingService,
  type OfflineQualifyingContext,
} from '@/services/offlineQualifyingService'
import { offlineSprintService, type OfflineSprintContext } from '@/services/offlineSprintService'
import { offlineGpService, type OfflineGpContext } from '@/services/offlineGpService'
import { offlineSyncService, type OfflineSyncReport } from '@/services/offlineSyncService'
import {
  offlineConflictResolutionService,
  type OfflineConflictDescriptor,
  type ResolveConflictParams,
} from '@/services/offlineConflictResolutionService'
import { OfflineConflictResolutionModal } from '@/components/career/OfflineConflictResolutionModal'
import { assets } from '@/lib/assets'
import { RefreshCw, CloudUpload, AlertCircle } from 'lucide-react'

export function OfflineCareerPage() {
  const [searchParams] = useSearchParams()
  const careerIdParam = searchParams.get('id') || undefined

  const [loading, setLoading] = useState(true)
  const [projection, setProjection] = useState<OfflineCareerProjection | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [isUnauthorized, setIsUnauthorized] = useState(false)
  const [isNotFound, setIsNotFound] = useState(false)

  // Mutação UPDATE_CAREER_NAME
  const [isRenaming, setIsRenaming] = useState(false)
  const [renamedTitle, setRenamedTitle] = useState('')
  const [isSavingName, setIsSavingName] = useState(false)

  // Sessão TL1 Modo Viagem (OFFLINE-03)
  const [practiceContext, setPracticeContext] = useState<OfflinePracticeContext | null>(null)
  const [isPracticeModalOpen, setIsPracticeModalOpen] = useState(false)
  const [loadingPractice, setLoadingPractice] = useState(false)

  // Sessão Qualifying Modo Viagem (OFFLINE-04)
  const [qualifyingContext, setQualifyingContext] = useState<OfflineQualifyingContext | null>(null)
  const [isQualifyingModalOpen, setIsQualifyingModalOpen] = useState(false)
  const [loadingQualifying, setLoadingQualifying] = useState(false)

  // Sessão Sprint Modo Viagem (OFFLINE-05)
  const [sprintContext, setSprintContext] = useState<OfflineSprintContext | null>(null)
  const [isSprintModalOpen, setIsSprintModalOpen] = useState(false)
  const [loadingSprint, setLoadingSprint] = useState(false)

  // Sessão GP Modo Viagem (OFFLINE-06)
  const [gpContext, setGpContext] = useState<OfflineGpContext | null>(null)
  const [isGpModalOpen, setIsGpModalOpen] = useState(false)
  const [loadingGp, setLoadingGp] = useState(false)

  // Estados de Sincronização da Outbox (OFFLINE-SYNC-01)
  const [isSyncing, setIsSyncing] = useState(false)
  const [syncReport, setSyncReport] = useState<OfflineSyncReport | null>(null)

  // Resolução Assistida de Conflitos (OFFLINE-SYNC-02)
  const [openConflicts, setOpenConflicts] = useState<OfflineConflictDescriptor[]>([])
  const [activeConflictModal, setActiveConflictModal] = useState<OfflineConflictDescriptor | null>(
    null,
  )
  const [isResolvingConflict, setIsResolvingConflict] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const result = await offlineViewService.loadCareerProjection(careerIdParam)
      if (result.success && result.projection) {
        setProjection(result.projection)
        setRenamedTitle(result.projection.careerName)
        setErrorMsg(null)
        setIsUnauthorized(false)
        setIsNotFound(false)

        // Verificar conflitos abertos na outbox
        const auth = offlineViewService.getAuthorizedContext()
        if (auth) {
          try {
            const conflicts = await offlineConflictResolutionService.getOpenConflicts(
              auth.userId,
              result.projection.careerId,
            )
            setOpenConflicts(conflicts)
          } catch {
            setOpenConflicts([])
          }
        }
      } else {
        setErrorMsg(result.error || 'Não foi possível carregar a cópia local.')
        setIsUnauthorized(Boolean(result.unauthorized))
        setIsNotFound(Boolean(result.notFound))
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [careerIdParam])

  useEffect(() => {
    let isMounted = true
    loadData()
    return () => {
      isMounted = false
    }
  }, [loadData])

  // Tratar renomeação de carreira via offlineMutationService
  const handleSaveCareerName = async () => {
    if (!projection || !renamedTitle.trim() || renamedTitle === projection.careerName) {
      setIsRenaming(false)
      return
    }

    setIsSavingName(true)
    try {
      const authContext = offlineViewService.getAuthorizedContext()
      if (!authContext) throw new Error('Sessão offline não autorizada.')

      const res = await offlineMutationService.updateCareerName(
        authContext.userId,
        projection.careerId,
        projection.localRevision,
        renamedTitle.trim(),
      )

      if (res.status === 'SUCCESS' || res.status === 'ALREADY_APPLIED') {
        toast({
          title: 'Carreira Renomeada',
          description: `Nome salvo localmente na Revisão #${res.resultingRevision}.`,
        })
        await loadData()
        setIsRenaming(false)
      } else if (res.status === 'CONFLICT') {
        toast({
          title: 'Conflito de Revisão',
          description: 'A cópia local foi alterada em outra aba ou processo.',
          variant: 'destructive',
        })
        await loadData()
      } else {
        toast({
          title: 'Falha ao Renomear',
          description: res.error || 'Erro desconhecido na mutação local.',
          variant: 'destructive',
        })
      }
    } catch (err) {
      toast({
        title: 'Erro',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      })
    } finally {
      setIsSavingName(false)
    }
  }

  // Abrir Qualifying Modo Viagem (OFFLINE-04)
  const handleOpenQualifying = async () => {
    if (!projection) return
    setLoadingQualifying(true)
    try {
      const auth = offlineViewService.getAuthorizedContext()
      if (!auth) throw new Error('Sessão offline não autorizada.')

      const res = await offlineQualifyingService.loadQualifyingContext(
        auth.userId,
        projection.careerId,
      )
      if (res.success && res.context) {
        setQualifyingContext(res.context)
        setIsQualifyingModalOpen(true)
      } else {
        toast({
          title: 'Não é possível iniciar Classificação',
          description: res.error || 'Pré-condições do Qualifying não satisfeitas no snapshot.',
          variant: 'destructive',
        })
      }
    } catch (err) {
      toast({
        title: 'Erro ao abrir Classificação',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      })
    } finally {
      setLoadingQualifying(false)
    }
  }

  // Abrir Sprint Modo Viagem (OFFLINE-05)
  const handleOpenSprint = async () => {
    if (!projection) return
    setLoadingSprint(true)
    try {
      const auth = offlineViewService.getAuthorizedContext()
      if (!auth) {
        toast({
          title: 'Sessão Não Autorizada',
          description: 'Acesso local não autenticado.',
          variant: 'destructive',
        })
        return
      }

      const res = await offlineSprintService.loadSprintContext(auth.userId, projection.careerId)
      if (!res.success || !res.context) {
        toast({
          title: 'Sprint Indisponível',
          description: res.error || 'Não foi possível carregar a sessão Sprint.',
          variant: 'destructive',
        })
        return
      }

      setSprintContext(res.context)
      setIsSprintModalOpen(true)
    } catch (e) {
      toast({
        title: 'Erro ao Abrir Sprint',
        description: e instanceof Error ? e.message : 'Falha desconhecida.',
        variant: 'destructive',
      })
    } finally {
      setLoadingSprint(false)
    }
  }

  // Abrir GP Modo Viagem (OFFLINE-06)
  const handleOpenGp = async () => {
    if (!projection) return
    setLoadingGp(true)
    try {
      const auth = offlineViewService.getAuthorizedContext()
      if (!auth) {
        toast({
          title: 'Sessão Não Autorizada',
          description: 'Acesso local não autenticado.',
          variant: 'destructive',
        })
        return
      }

      const res = await offlineGpService.loadGpContext(auth.userId, projection.careerId)
      if (!res.success || !res.context) {
        toast({
          title: 'Grande Prêmio Indisponível',
          description: res.error || 'Não foi possível carregar a sessão do Grande Prêmio.',
          variant: 'destructive',
        })
        return
      }

      setGpContext(res.context)
      setIsGpModalOpen(true)
    } catch (e) {
      toast({
        title: 'Erro ao Abrir Grande Prêmio',
        description: e instanceof Error ? e.message : 'Falha desconhecida.',
        variant: 'destructive',
      })
    } finally {
      setLoadingGp(false)
    }
  }

  // Ação explícita de Sincronização com o Backend (OFFLINE-SYNC-01)
  const handleSyncProgress = async () => {
    if (!projection) return
    setIsSyncing(true)
    setSyncReport(null)
    try {
      const auth = offlineViewService.getAuthorizedContext()
      if (!auth) {
        toast({
          title: 'Sessão Não Autorizada',
          description: 'Acesso local não autenticado.',
          variant: 'destructive',
        })
        return
      }

      const report = await offlineSyncService.syncCareerOutbox(auth.userId, projection.careerId)
      setSyncReport(report)

      if (report.conflicts > 0) {
        toast({
          title: 'Conflito Detectado',
          description: 'Conflito detectado — nenhuma alteração posterior foi aplicada.',
          variant: 'destructive',
        })
      } else if (report.failed > 0) {
        toast({
          title: 'Falha Técnica na Sincronização',
          description: report.errorMessage || 'Erro ao sincronizar operações com o servidor.',
          variant: 'destructive',
        })
      } else if (report.synced > 0 || report.alreadyApplied > 0) {
        toast({
          title: 'Sincronização Concluída',
          description: `${report.synced} comando(s) aplicado(s) no servidor.${report.localSnapshotRefreshed ? ' Base local atualizada.' : ''}`,
        })
      } else {
        toast({
          title: 'Nada a Sincronizar',
          description: 'A outbox já está sincronizada com o servidor.',
        })
      }

      await loadData()
    } catch (err) {
      toast({
        title: 'Erro no Sync',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      })
    } finally {
      setIsSyncing(false)
    }
  }

  // Executar resolução de conflito (OFFLINE-SYNC-02)
  const handleResolveConflict = async (params: ResolveConflictParams) => {
    setIsResolvingConflict(true)
    try {
      const res = await offlineConflictResolutionService.executeResolution(params)
      if (res.success) {
        toast({
          title: 'Conflito Resolvido',
          description: `Resolução aplicada com sucesso (${res.resolutionType}).`,
        })
        setActiveConflictModal(null)
        await loadData()

        // Após resolução bem-sucedida, tentar retomar sincronização se a outbox tiver comandos
        const auth = offlineViewService.getAuthorizedContext()
        if (auth && projection) {
          toast({
            title: 'Retomando Sincronização',
            description: 'Processando comandos restantes da outbox...',
          })
          const nextReport = await offlineSyncService.syncCareerOutbox(
            auth.userId,
            projection.careerId,
          )
          setSyncReport(nextReport)
          await loadData()
        }
      } else {
        toast({
          title: 'Falha ao Resolver Conflito',
          description: res.error || 'Não foi possível concluir a resolução.',
          variant: 'destructive',
        })
      }
    } catch (err) {
      toast({
        title: 'Erro de Resolução',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      })
    } finally {
      setIsResolvingConflict(false)
    }
  }

  // Abrir TL1 Modo Viagem (OFFLINE-03)
  const handleOpenPractice = async () => {
    if (!projection) return
    setLoadingPractice(true)
    try {
      const auth = offlineViewService.getAuthorizedContext()
      if (!auth) throw new Error('Sessão offline não autorizada.')

      const res = await offlinePracticeService.loadPracticeContext(auth.userId, projection.careerId)
      if (res.success && res.context) {
        setPracticeContext(res.context)
        setIsPracticeModalOpen(true)
      } else {
        toast({
          title: 'Não é possível iniciar Treino Livre',
          description: res.error || 'Pré-condições do TL1 não satisfeitas no snapshot.',
          variant: 'destructive',
        })
      }
    } catch (err) {
      toast({
        title: 'Erro ao abrir sessão esportiva',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      })
    } finally {
      setLoadingPractice(false)
    }
  }

  // Formatação de data da captura
  const formattedCapturedAt = projection
    ? new Date(projection.capturedAt).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : ''

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col justify-between">
      {/* Barra de Cabeçalho Superior Minimalista e Autocontida */}
      <header className="border-b border-border/40 bg-card/60 backdrop-blur sticky top-0 z-20 px-4 md:px-8 py-3.5">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              to="/carreiras"
              className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground hover:text-foreground transition-colors p-1.5 rounded-lg hover:bg-muted/30"
              title="Voltar às carreiras"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Voltar</span>
            </Link>
            <div className="h-4 w-px bg-border/40 hidden sm:block" />
            <div className="flex items-center gap-2">
              <span className="font-extrabold tracking-wider text-sm font-mono text-primary">
                APEX GP
              </span>
              <Badge
                variant="outline"
                className="bg-cyan-500/10 text-cyan-400 border-cyan-500/30 text-[10px] font-mono gap-1"
              >
                <WifiOff className="w-3 h-3" /> CONSULTA OFFLINE
              </Badge>
            </div>
          </div>

          <div className="text-right">
            <span className="text-[11px] font-mono text-muted-foreground hidden sm:inline">
              Modo Cópia Local · Somente Leitura
            </span>
          </div>
        </div>
      </header>

      {/* Conteúdo Principal */}
      <main className="max-w-6xl w-full mx-auto px-4 md:px-8 py-8 flex-1 space-y-6">
        {/* Banner Permanente e Obrigatório de Somente Consulta */}
        <div className="p-4 rounded-xl border border-cyan-500/30 bg-cyan-950/20 text-cyan-200 text-xs md:text-sm flex items-start gap-3 shadow-lg">
          <Info className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold text-foreground">
              Cópia local — somente consulta.{' '}
              {formattedCapturedAt && (
                <span className="text-cyan-300 font-mono">
                  Dados capturados em {formattedCapturedAt}.
                </span>
              )}
            </p>
            <p className="text-xs text-muted-foreground">
              Alterações e sincronização ainda não estão disponíveis neste modo. Para avançar
              corridas, contratar pilotos ou modificar componentes, reconecte-se com a internet.
            </p>
          </div>
        </div>

        {/* Estados de Carregamento, Erro ou Apresentação dos Dados */}
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3 text-muted-foreground">
            <div className="w-8 h-8 rounded-full border-2 border-primary border-t-transparent animate-spin" />
            <p className="text-xs font-mono">
              Lendo snapshot do armazenamento local (IndexedDB)...
            </p>
          </div>
        ) : errorMsg || !projection ? (
          <div className="p-8 rounded-2xl border border-border/50 bg-card/40 text-center space-y-4 max-w-lg mx-auto my-12">
            <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center mx-auto text-amber-400">
              {isUnauthorized ? (
                <ShieldAlert className="w-7 h-7" />
              ) : isNotFound ? (
                <Database className="w-7 h-7" />
              ) : (
                <AlertTriangle className="w-7 h-7" />
              )}
            </div>
            <div className="space-y-2">
              <h2 className="text-lg font-bold text-foreground">
                {isUnauthorized
                  ? 'Acesso Local Não Autorizado'
                  : isNotFound
                    ? 'Cópia Local Não Encontrada'
                    : 'Falha ao Abrir Cópia Local'}
              </h2>
              <p className="text-xs text-muted-foreground leading-relaxed">{errorMsg}</p>
            </div>
            <div className="pt-2 flex flex-wrap gap-2 justify-center">
              <Button asChild size="sm" variant="outline" className="font-mono text-xs">
                <Link to="/carreiras">Ir para Gerenciador de Carreiras</Link>
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Bloco 1: Cabeçalho da Carreira */}
            <div className="rounded-2xl border border-border/40 bg-card/50 p-6 backdrop-blur shadow-xl">
              <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <img
                    src={projection.teamLogoUrl}
                    alt=""
                    className="w-16 h-16 rounded-xl border border-border/50 bg-black/50 p-1 object-cover shrink-0"
                    onError={(e) => {
                      e.currentTarget.src = assets.branding.logo
                    }}
                  />
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-mono font-bold uppercase tracking-wider text-primary">
                        {projection.managedTeamCode}
                      </span>
                      <Badge variant="outline" className="text-[10px] font-mono border-border/60">
                        Rev #{projection.localRevision}
                      </Badge>
                      {projection.integrityVerified ? (
                        <Badge className="bg-emerald-600/20 text-emerald-400 border-emerald-500/30 text-[10px] font-mono gap-1">
                          <ShieldCheck className="w-3 h-3" /> HASH VÁLIDO
                        </Badge>
                      ) : (
                        <Badge className="bg-amber-600/20 text-amber-400 border-amber-500/30 text-[10px] font-mono gap-1">
                          <ShieldAlert className="w-3 h-3" /> DIVERGÊNCIA DE HASH
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      {isRenaming ? (
                        <div className="flex items-center gap-2">
                          <Input
                            value={renamedTitle}
                            onChange={(e) => setRenamedTitle(e.target.value)}
                            className="h-8 max-w-xs font-bold text-lg bg-background"
                            disabled={isSavingName}
                            autoFocus
                          />
                          <Button
                            size="sm"
                            variant="default"
                            onClick={handleSaveCareerName}
                            disabled={isSavingName}
                            className="h-8 w-8 p-0"
                            title="Salvar nome localmente"
                          >
                            <Check className="w-4 h-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setIsRenaming(false)
                              setRenamedTitle(projection.careerName)
                            }}
                            disabled={isSavingName}
                            className="h-8 w-8 p-0"
                            title="Cancelar"
                          >
                            <X className="w-4 h-4" />
                          </Button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-foreground">
                            {projection.careerName}
                          </h1>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setIsRenaming(true)}
                            className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                            title="Renomear carreira na cópia local"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      )}

                      {/* Badge N pendentes */}
                      {(projection.pendingOperationsCount ?? 0) > 0 && (
                        <Badge
                          variant="secondary"
                          className="bg-amber-500/10 text-amber-400 border-amber-500/30 text-[10px] font-mono"
                        >
                          {projection.pendingOperationsCount}{' '}
                          {projection.pendingOperationsCount === 1 ? 'pendente' : 'pendentes'}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Equipe Oficial:{' '}
                      <strong className="text-foreground">{projection.managedTeamName}</strong>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap md:flex-col items-start md:items-end gap-2 text-xs font-mono text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-cyan-400" />
                    Captura: <strong className="text-foreground">{formattedCapturedAt}</strong>
                  </span>
                  <span className="flex items-center gap-1.5 text-[11px]">
                    <HardDrive className="w-3 h-3 text-muted-foreground" />
                    ID da Carreira: {projection.careerId}
                  </span>
                </div>
              </div>

              {/* Painel Canônico de Sincronização da Outbox (OFFLINE-SYNC-01) */}
              <div className="mt-6 p-4 rounded-xl border border-primary/30 bg-primary/5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <CloudUpload className="w-4 h-4 text-primary" />
                      <h3 className="text-sm font-bold text-foreground">
                        Sincronização com o Backend
                      </h3>
                      {(projection.pendingOperationsCount ?? 0) > 0 ? (
                        <Badge
                          variant="secondary"
                          className="bg-amber-500/10 text-amber-400 border-amber-500/30 text-[10px] font-mono"
                        >
                          {projection.pendingOperationsCount}{' '}
                          {projection.pendingOperationsCount === 1 ? 'pendente' : 'pendentes'}
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="bg-emerald-500/10 text-emerald-400 border-emerald-500/30 text-[10px] font-mono"
                        >
                          Outbox em dia
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Reaplica as mutações legítimas feitas offline de forma idempotente e segura.
                    </p>
                  </div>

                  <Button
                    onClick={handleSyncProgress}
                    disabled={isSyncing}
                    size="sm"
                    className="font-mono text-xs gap-2 shrink-0 bg-primary text-primary-foreground hover:bg-primary/90"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                    {isSyncing ? 'Sincronizando...' : 'Sincronizar progresso'}
                  </Button>
                </div>

                {/* Exibição do Relatório de Sincronização */}
                {syncReport && (
                  <div className="pt-3 border-t border-border/40 space-y-3">
                    <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
                      <span className="text-muted-foreground">
                        Total: <strong className="text-foreground">{syncReport.total}</strong>
                      </span>
                      <span className="text-emerald-400">
                        Sincronizados: <strong>{syncReport.synced}</strong>
                      </span>
                      {syncReport.alreadyApplied > 0 && (
                        <span className="text-cyan-400">
                          Já aplicados: <strong>{syncReport.alreadyApplied}</strong>
                        </span>
                      )}
                      {syncReport.conflicts > 0 && (
                        <span className="text-destructive font-bold">
                          Conflitos: <strong>{syncReport.conflicts}</strong>
                        </span>
                      )}
                      {syncReport.failed > 0 && (
                        <span className="text-amber-400">
                          Falhas técnicas: <strong>{syncReport.failed}</strong>
                        </span>
                      )}
                    </div>

                    {/* Mensagem de Conflito Stop-on-Conflict */}
                    {syncReport.stopOnConflict && (
                      <div className="p-3 rounded-lg bg-destructive/15 border border-destructive/30 text-destructive text-xs space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2 font-bold">
                            <AlertCircle className="w-4 h-4" />
                            Conflito detectado — nenhuma alteração posterior foi aplicada.
                          </div>
                          {openConflicts.length > 0 && (
                            <Button
                              size="sm"
                              variant="destructive"
                              className="text-xs font-mono h-7 px-2.5"
                              onClick={() => setActiveConflictModal(openConflicts[0])}
                            >
                              Resolver Conflito
                            </Button>
                          )}
                        </div>
                        <p className="text-[11px] text-destructive/90">
                          O servidor divergiu do estado base esperado ou foi alterado em outro
                          dispositivo. Resolva de forma assistida para permitir o avanço da outbox.
                        </p>
                      </div>
                    )}

                    {/* Botão de Resolução quando há conflitos abertos detectados previamente */}
                    {!syncReport.stopOnConflict && openConflicts.length > 0 && (
                      <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-center justify-between">
                        <div className="space-y-0.5">
                          <span className="font-bold block">
                            Existe {openConflicts.length} conflito pendente de resolução.
                          </span>
                          <span className="text-[11px] text-amber-200/80">
                            {openConflicts[0].summary}
                          </span>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs font-mono border-amber-500/40 text-amber-300 hover:bg-amber-500/20"
                          onClick={() => setActiveConflictModal(openConflicts[0])}
                        >
                          Resolver Agora
                        </Button>
                      </div>
                    )}

                    {/* Lista resumida de comandos do sync */}
                    {syncReport.commands.length > 0 && (
                      <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                        {syncReport.commands.map((cmd) => (
                          <div
                            key={cmd.id}
                            className="p-2 rounded bg-background/60 border border-border/30 flex items-center justify-between text-[11px] font-mono"
                          >
                            <div className="flex items-center gap-2 truncate">
                              <span className="text-muted-foreground truncate">
                                {cmd.operationType}
                              </span>
                              <span className="text-[10px] text-muted-foreground/70">
                                (rev #{cmd.baseRevision} → #{cmd.resultingRevision})
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {cmd.status === 'SYNCED' && (
                                <Badge className="bg-emerald-500/20 text-emerald-400 border-emerald-500/30 text-[9px]">
                                  Sincronizado
                                </Badge>
                              )}
                              {cmd.status === 'CONFLICT' && (
                                <Badge className="bg-destructive/20 text-destructive border-destructive/30 text-[9px]">
                                  Conflito
                                </Badge>
                              )}
                              {cmd.status === 'FAILED' && (
                                <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/30 text-[9px]">
                                  Falha
                                </Badge>
                              )}
                              {cmd.status === 'PENDING' && (
                                <Badge
                                  variant="outline"
                                  className="text-[9px] text-muted-foreground"
                                >
                                  Aguardando
                                </Badge>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Informações de incompletude quando aplicável */}
              {!projection.isComplete && projection.incompletionReasons && (
                <div className="mt-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <strong>Aviso de integridade parcial:</strong> Esta cópia foi salva com dados
                    ausentes no momento da captura:
                    <ul className="list-disc list-inside mt-1 text-[11px] text-amber-200/90">
                      {projection.incompletionReasons.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>

            {/* Grid 2 Colunas: Pilotos Titulares e Calendário/Próximo Evento */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Bloco 2: Pilotos Titulares */}
              <div className="rounded-2xl border border-border/40 bg-card/40 p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-border/30 pb-3">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-primary" />
                    <h2 className="text-base font-bold text-foreground">Pilotos Titulares</h2>
                  </div>
                  <span className="text-[11px] font-mono text-muted-foreground">
                    Escalação capturada
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Piloto 1 */}
                  <div className="p-4 rounded-xl bg-black/40 border border-border/40 space-y-3">
                    <div className="flex items-center gap-3">
                      <img
                        src={projection.driver1.portraitUrl}
                        alt=""
                        className="w-12 h-12 rounded-xl object-cover bg-black/60 border border-border/50 shrink-0"
                        onError={(e) => {
                          e.currentTarget.src = '/placeholder.svg'
                        }}
                      />
                      <div className="min-w-0">
                        <span className="text-[10px] font-mono uppercase text-muted-foreground block">
                          Carro 1 · {projection.driver1.shortName}
                        </span>
                        <h3
                          className="text-sm font-bold text-foreground truncate"
                          title={projection.driver1.name}
                        >
                          {projection.driver1.name}
                        </h3>
                        {projection.driver1.countryCode && (
                          <span className="text-[10px] font-mono text-muted-foreground">
                            {projection.driver1.countryCode}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-border/30 flex items-center justify-between text-xs font-mono">
                      <span className="text-muted-foreground">Classificação Geral:</span>
                      <strong className="text-foreground">
                        {projection.driver1.overall ? `${projection.driver1.overall} OVR` : '—'}
                      </strong>
                    </div>

                    {projection.driver1.isProcedural && (
                      <Badge
                        variant="outline"
                        className="text-[9px] font-mono border-indigo-500/30 text-indigo-400"
                      >
                        Piloto Procedural
                      </Badge>
                    )}
                  </div>

                  {/* Piloto 2 */}
                  <div className="p-4 rounded-xl bg-black/40 border border-border/40 space-y-3">
                    <div className="flex items-center gap-3">
                      <img
                        src={projection.driver2.portraitUrl}
                        alt=""
                        className="w-12 h-12 rounded-xl object-cover bg-black/60 border border-border/50 shrink-0"
                        onError={(e) => {
                          e.currentTarget.src = '/placeholder.svg'
                        }}
                      />
                      <div className="min-w-0">
                        <span className="text-[10px] font-mono uppercase text-muted-foreground block">
                          Carro 2 · {projection.driver2.shortName}
                        </span>
                        <h3
                          className="text-sm font-bold text-foreground truncate"
                          title={projection.driver2.name}
                        >
                          {projection.driver2.name}
                        </h3>
                        {projection.driver2.countryCode && (
                          <span className="text-[10px] font-mono text-muted-foreground">
                            {projection.driver2.countryCode}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-border/30 flex items-center justify-between text-xs font-mono">
                      <span className="text-muted-foreground">Classificação Geral:</span>
                      <strong className="text-foreground">
                        {projection.driver2.overall ? `${projection.driver2.overall} OVR` : '—'}
                      </strong>
                    </div>

                    {projection.driver2.isProcedural && (
                      <Badge
                        variant="outline"
                        className="text-[9px] font-mono border-indigo-500/30 text-indigo-400"
                      >
                        Piloto Procedural
                      </Badge>
                    )}
                  </div>
                </div>

                <p className="text-[10px] font-mono text-muted-foreground text-center pt-1">
                  Nota: Potencial e desenvolvimento dos pilotos são ocultos por regulamento.
                </p>
              </div>

              {/* Bloco 3: Calendário e Próximo Evento */}
              <div className="rounded-2xl border border-border/40 bg-card/40 p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-border/30 pb-3">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-primary" />
                    <h2 className="text-base font-bold text-foreground">Temporada e Calendário</h2>
                  </div>
                  <Badge variant="outline" className="text-[11px] font-mono text-foreground">
                    Ano {projection.seasonYear}
                  </Badge>
                </div>

                <div className="p-4 rounded-xl bg-black/40 border border-border/40 space-y-3">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-muted-foreground">Progresso do Campeonato:</span>
                    <strong className="text-foreground">
                      Etapa {projection.currentRound} de {projection.totalRounds}
                    </strong>
                  </div>

                  <div className="w-full bg-black/60 rounded-full h-2 overflow-hidden border border-border/30">
                    <div
                      className="bg-primary h-full"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (projection.currentRound / Math.max(1, projection.totalRounds)) * 100,
                          ),
                        )}%`,
                      }}
                    />
                  </div>

                  <div className="pt-2 border-t border-border/30 space-y-3">
                    <span className="text-[10px] font-mono uppercase text-muted-foreground block flex items-center gap-1 mb-1.5">
                      <Flag className="w-3 h-3 text-primary" /> Próximo Evento Disponível
                    </span>

                    {projection.nextEvent ? (
                      <div className="space-y-2">
                        <div className="flex items-baseline justify-between gap-2">
                          <h3 className="text-base font-extrabold text-foreground">
                            Etapa {projection.nextEvent.round}: {projection.nextEvent.trackName}
                          </h3>
                          <Badge variant="secondary" className="text-[10px] font-mono uppercase">
                            {projection.nextEvent.weekendFormat}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground font-mono">
                          Circuito:{' '}
                          {projection.nextEvent.circuitId || projection.nextEvent.trackName}
                          {projection.nextEvent.countryCode
                            ? ` (${projection.nextEvent.countryCode})`
                            : ''}{' '}
                          · Estágio: {projection.currentStage || projection.nextEvent.status}
                        </p>

                        {/* Botões de Ação do Fim de Semana: TL1, Qualifying e Sprint */}
                        <div className="pt-2 flex flex-col gap-2">
                          {projection.isSprintWeekend && projection.isSprintEligible ? (
                            <div className="space-y-2">
                              <div className="w-full p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-mono flex items-center justify-between">
                                <span className="flex items-center gap-1.5">
                                  <Trophy className="w-3.5 h-3.5 text-amber-400" />
                                  Fim de Semana com Corrida Sprint
                                </span>
                                <span className="text-[10px] text-amber-400/80">
                                  Grid Disponível
                                </span>
                              </div>
                              <Button
                                onClick={handleOpenSprint}
                                disabled={loadingSprint}
                                size="sm"
                                className="w-full bg-amber-600 hover:bg-amber-500 text-white font-mono text-xs gap-2"
                              >
                                <Play className="w-3.5 h-3.5" />
                                {loadingSprint
                                  ? 'Carregando snapshot...'
                                  : 'Iniciar Corrida Sprint (Modo Viagem)'}
                              </Button>
                            </div>
                          ) : projection.isSprintWeekend && projection.isSprintCompleted ? (
                            <div className="w-full p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-mono flex items-center justify-between">
                              <span className="flex items-center gap-1.5">
                                <ShieldCheck className="w-4 h-4 text-amber-400" />
                                Corrida Sprint Concluída (Pontos Creditados)
                              </span>
                              <span className="text-[10px] text-muted-foreground">
                                Pneus Sincronizados
                              </span>
                            </div>
                          ) : projection.isTl1Eligible ? (
                            <Button
                              onClick={handleOpenPractice}
                              disabled={loadingPractice}
                              size="sm"
                              className="w-full bg-cyan-600 hover:bg-cyan-500 text-white font-mono text-xs gap-2"
                            >
                              <Play className="w-3.5 h-3.5" />
                              {loadingPractice
                                ? 'Carregando snapshot...'
                                : 'Continuar Fim de Semana (Iniciar TL1)'}
                            </Button>
                          ) : projection.isTl1Completed && !projection.isQualifyingCompleted ? (
                            <div className="space-y-2">
                              <div className="w-full p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-mono flex items-center justify-between">
                                <span className="flex items-center gap-1.5">
                                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                                  Treino Livre 1 Concluído
                                </span>
                                <span className="text-[10px] text-muted-foreground">
                                  Estágio: {projection.currentStage}
                                </span>
                              </div>
                              <Button
                                onClick={handleOpenQualifying}
                                disabled={loadingQualifying}
                                size="sm"
                                className="w-full bg-purple-600 hover:bg-purple-500 text-white font-mono text-xs gap-2"
                              >
                                <Play className="w-3.5 h-3.5" />
                                {loadingQualifying
                                  ? 'Carregando snapshot...'
                                  : `Continuar para Classificação (${projection.currentStage === 'Q2' ? 'Q2' : projection.currentStage === 'Q3' ? 'Q3' : 'Q1'})`}
                              </Button>
                            </div>
                          ) : projection.isGpCompleted ? (
                            <div className="w-full p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-mono flex items-center justify-between">
                              <span className="flex items-center gap-1.5">
                                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                                Grande Prêmio Concluído (Resultado Homologado)
                              </span>
                              <span className="text-[10px] text-muted-foreground">
                                Pontos e Desgaste Gravados
                              </span>
                            </div>
                          ) : projection.isGpEligible ? (
                            <div className="space-y-2">
                              <div className="w-full p-2 rounded-lg bg-purple-500/10 border border-purple-500/30 text-purple-300 text-xs font-mono flex items-center justify-between">
                                <span className="flex items-center gap-1.5">
                                  <ShieldCheck className="w-3.5 h-3.5 text-purple-400" />
                                  Grid Oficial Homologado
                                </span>
                                <span className="text-[10px] text-muted-foreground">
                                  Pronto para o GP
                                </span>
                              </div>
                              <Button
                                onClick={handleOpenGp}
                                disabled={loadingGp}
                                size="sm"
                                className="w-full bg-amber-600 hover:bg-amber-500 text-white font-mono text-xs gap-2"
                              >
                                <Play className="w-3.5 h-3.5" />
                                {loadingGp
                                  ? 'Carregando snapshot...'
                                  : 'Iniciar Grande Prêmio (Modo Viagem)'}
                              </Button>
                            </div>
                          ) : (
                            <div className="w-full p-2 rounded bg-muted/20 text-xs font-mono text-muted-foreground text-center">
                              Estágio atual: {projection.currentStage || 'Aguardando sessão'}
                            </div>
                          )}
                        </div>
                      </div>
                    ) : projection.isSeasonCompleted ? (
                      <div className="p-2.5 rounded bg-black/60 text-xs font-mono text-muted-foreground">
                        Temporada {projection.seasonYear} concluída. Não há próximo evento nesta
                        cópia. (A temporada seguinte não é gerada localmente).
                      </div>
                    ) : (
                      <div className="p-2.5 rounded bg-black/60 text-xs font-mono text-muted-foreground">
                        Nenhum evento pendente registrado nesta cópia.
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-between text-[11px] font-mono text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5" /> Hash SHA-256:
                  </span>
                  <span className="truncate max-w-[200px]" title={projection.contentIntegrityHash}>
                    {projection.contentIntegrityHash
                      ? `${projection.contentIntegrityHash.slice(0, 16)}...`
                      : 'N/A'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Rodapé Minimalista */}
      <footer className="border-t border-border/30 py-4 px-4 text-center text-xs font-mono text-muted-foreground">
        <span>APEX GP Manager 2.0 · Cópia local de consulta · Modo offline</span>
      </footer>

      {/* Modal Interativo de Treino Livre 1 no Modo Viagem (OFFLINE-03) */}
      {isPracticeModalOpen && practiceContext && (
        <OfflinePracticeModal
          context={practiceContext}
          onClose={() => setIsPracticeModalOpen(false)}
          onSessionCompleted={async () => {
            setIsPracticeModalOpen(false)
            await loadData()
          }}
        />
      )}

      {/* Modal Interativo de Classificação no Modo Viagem (OFFLINE-04) */}
      {isQualifyingModalOpen && qualifyingContext && (
        <OfflineQualifyingModal
          context={qualifyingContext}
          onClose={() => setIsQualifyingModalOpen(false)}
          onSessionCompleted={async () => {
            setIsQualifyingModalOpen(false)
            await loadData()
          }}
        />
      )}

      {/* Modal Interativo de Corrida Sprint no Modo Viagem (OFFLINE-05) */}
      {isSprintModalOpen && sprintContext && (
        <OfflineSprintModal
          context={sprintContext}
          onClose={() => setIsSprintModalOpen(false)}
          onSessionCompleted={async () => {
            setIsSprintModalOpen(false)
            await loadData()
          }}
        />
      )}

      {/* Modal Interativo de Grande Prêmio no Modo Viagem (OFFLINE-06) */}
      {isGpModalOpen && gpContext && (
        <OfflineGpModal
          context={gpContext}
          onClose={() => setIsGpModalOpen(false)}
          onSessionCompleted={async () => {
            setIsGpModalOpen(false)
            await loadData()
          }}
        />
      )}

      {/* Modal de Resolução Assistida de Conflitos (OFFLINE-SYNC-02) */}
      {activeConflictModal && (
        <OfflineConflictResolutionModal
          conflict={activeConflictModal}
          isOpen={Boolean(activeConflictModal)}
          isResolving={isResolvingConflict}
          onClose={() => setActiveConflictModal(null)}
          onResolve={handleResolveConflict}
        />
      )}
    </div>
  )
}
export default OfflineCareerPage
