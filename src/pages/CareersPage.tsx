import { useEffect, useState, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Trophy,
  Play,
  Save,
  Trash2,
  Plus,
  RefreshCw,
  Clock,
  CarFront,
  Users,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  Sparkles,
  HardDrive,
  CheckCircle,
  Database,
  Info,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { careerService, type CareerSummary } from '@/services/career'
import { assetsResolver } from '@/services/assetsResolver'
import { isUserAdmin } from '@/services/authorizationService'
import { assets } from '@/lib/assets'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Shield } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import { getMaxCareersAllowed } from '@/config/careerLimits'
import { offlineCareerService, type OfflineCareerStatus } from '@/services/offlineCareerService'
import {
  checkStorageAvailability,
  requestStoragePersistence,
  type StorageAvailabilityReport,
} from '@/services/offlineStorage'
import {
  appPackageService,
  type LocalAppPackageStatus,
  type AppPackagePrepareProgress,
} from '@/services/appPackageService'
import { Package, Download, AlertCircle, Eye } from 'lucide-react'
import { offlineViewService } from '@/services/offlineViewService'

export function CareersPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const isAdmin = isUserAdmin(user)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [summaries, setSummaries] = useState<CareerSummary[]>([])
  const [savingCareerId, setSavingCareerId] = useState<string | null>(null)

  // Estados da Cópia Local (OFFLINE-01A)
  const [offlineStatuses, setOfflineStatuses] = useState<Record<string, OfflineCareerStatus>>({})
  const [savingLocalCareerId, setSavingLocalCareerId] = useState<string | null>(null)
  const [storageReport, setStorageReport] = useState<StorageAvailabilityReport | null>(null)

  // Estados do Pacote Local de Arquivos (OFFLINE-01B-B1)
  const [appPackageStatus, setAppPackageStatus] = useState<LocalAppPackageStatus | null>(null)
  const [isPreparingPackage, setIsPreparingPackage] = useState(false)
  const [prepareProgress, setPrepareProgress] = useState<AppPackagePrepareProgress | null>(null)
  const [prepareModalOpen, setPrepareModalOpen] = useState(false)

  // Estado do Modal de Confirmação de Exclusão
  const [deleteModalOpen, setDeleteModalOpen] = useState(false)
  const [careerToDelete, setCareerToDelete] = useState<CareerSummary | null>(null)
  const [confirmationInput, setConfirmationInput] = useState('')
  const [isDeleting, setIsDeleting] = useState(false)

  // Limite configurado via careerLimits.ts (informativo / flexível para o futuro)
  const maxCareersAllowed = useMemo(() => {
    return getMaxCareersAllowed(user?.role)
  }, [user?.role])

  const loadCareers = async () => {
    try {
      setRefreshing(true)
      const list = await careerService.listUserCareers()
      const loadedSummaries: CareerSummary[] = []

      // Garantir leitura da carreira ativa atual
      const activeCareer = await careerService.getActiveCareer()
      const activeId = activeCareer?.id

      const statuses: Record<string, OfflineCareerStatus> = {}
      for (const career of list) {
        const sum = await careerService.getCareerSummary(career)
        sum.isActive = career.id === activeId
        loadedSummaries.push(sum)

        // Consultar status da cópia local no IndexedDB
        try {
          const st = await offlineCareerService.getCareerOfflineStatus(career.id)
          statuses[career.id] = st
        } catch {
          // Continua em caso de falha de consulta ao IDB
        }
      }

      setSummaries(loadedSummaries)
      setOfflineStatuses(statuses)

      // Consultar quota e persistência do armazenamento do navegador
      const report = await checkStorageAvailability()
      setStorageReport(report)

      // Consultar status real dos arquivos do app no Cache Storage (OFFLINE-01B-B1)
      try {
        const pkgSt = await appPackageService.getPackageStatus()
        setAppPackageStatus(pkgSt)
      } catch {
        // Continua
      }
    } catch (err) {
      console.error('Erro ao carregar carreiras:', err)
      toast.error('Erro ao carregar a lista de carreiras.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    loadCareers()
  }, [])

  // Carregar e ativar a carreira
  const handleLoadCareer = (careerId: string) => {
    try {
      careerService.setActiveCareer(careerId)
      // Atualizar estado visual
      setSummaries((prev) =>
        prev.map((s) => ({
          ...s,
          isActive: s.career.id === careerId,
        })),
      )
      toast.success('Carreira carregada com sucesso!')
      navigate('/equipe')
    } catch (err) {
      console.error(err)
      toast.error('Não foi possível carregar a carreira.')
    }
  }

  // Forçar salvamento (touchCareerSave)
  const handleTouchSave = async (careerId: string, careerName: string) => {
    try {
      setSavingCareerId(careerId)
      await careerService.touchCareerSave(careerId)
      toast.success(`Carreira "${careerName}" salva com sucesso!`)
      await loadCareers()
    } catch (err) {
      console.error(err)
      toast.error('Falha ao salvar a carreira.')
    } finally {
      setSavingCareerId(null)
    }
  }

  // Ação OFFLINE-01A: Salvar cópia local para viagem
  const handleSaveLocalCopy = async (careerId: string, careerName: string) => {
    try {
      setSavingLocalCareerId(careerId)

      // Se o armazenamento não for persistente, solicitar persistência ao navegador
      if (storageReport && !storageReport.persisted) {
        await requestStoragePersistence()
      }

      const result = await offlineCareerService.saveLocalCopy(careerId)

      if (result.success && result.metadata) {
        // Registra autorização local da carreira salva para consulta offline
        if (user?.id) {
          offlineViewService.setAuthorizedContext(user.id, careerId)
        }
        toast.success(
          'Dados salvos neste dispositivo. O modo de jogo offline ainda não está disponível.',
          { duration: 5000 },
        )

        // Atualizar status local no estado da página
        const updatedStatus = await offlineCareerService.getCareerOfflineStatus(careerId)
        setOfflineStatuses((prev) => ({
          ...prev,
          [careerId]: updatedStatus,
        }))

        const updatedReport = await checkStorageAvailability()
        setStorageReport(updatedReport)
      } else {
        const errorMsg = result.error || 'Falha desconhecida ao salvar cópia local.'
        toast.error(`Não foi possível salvar a cópia local: ${errorMsg}`)
      }
    } catch (err) {
      console.error('Erro ao executar salvamento local:', err)
      const details = err instanceof Error ? err.message : String(err)
      toast.error(`Falha no salvamento local: ${details}`)
    } finally {
      setSavingLocalCareerId(null)
    }
  }

  // Ação OFFLINE-02A: Consultar cópia local
  const handleConsultLocalCopy = (careerId: string) => {
    if (user?.id) {
      offlineViewService.setAuthorizedContext(user.id, careerId)
    }
    navigate(`/offline/carreira?id=${encodeURIComponent(careerId)}`)
  }

  // Ação OFFLINE-01B-B1: Preparar arquivos do aplicativo
  const handleOpenPreparePackageModal = () => {
    setPrepareModalOpen(true)
  }

  const handleStartPreparePackage = async () => {
    try {
      setIsPreparingPackage(true)
      const res = await appPackageService.prepareAppPackage((prog) => {
        setPrepareProgress(prog)
      })

      if (res.success) {
        toast.success(res.message, { duration: 6000 })
        const updated = await appPackageService.getPackageStatus()
        setAppPackageStatus(updated)
      } else {
        toast.error(res.message, { duration: 6000 })
      }
    } catch (err) {
      console.error('Erro na preparação do pacote de arquivos:', err)
      const msg = err instanceof Error ? err.message : String(err)
      toast.error(`Falha ao preparar arquivos: ${msg}`)
    } finally {
      setIsPreparingPackage(false)
      const updated = await appPackageService.getPackageStatus()
      setAppPackageStatus(updated)
    }
  }

  // Abrir modal de exclusão
  const openDeleteModal = (summary: CareerSummary) => {
    setCareerToDelete(summary)
    setConfirmationInput('')
    setDeleteModalOpen(true)
  }

  // Confirmar exclusão com interação explícita
  const handleConfirmDelete = async () => {
    if (!careerToDelete) return

    const expectedText = careerToDelete.career.name.trim().toLowerCase()
    const enteredText = confirmationInput.trim().toLowerCase()

    if (enteredText !== expectedText && confirmationInput.trim().toUpperCase() !== 'CONFIRMAR') {
      toast.error(
        `Digite exatamente "${careerToDelete.career.name}" ou "CONFIRMAR" para autorizar a exclusão.`,
      )
      return
    }

    try {
      setIsDeleting(true)
      await careerService.deleteCareer(careerToDelete.career.id)
      toast.success(`Carreira "${careerToDelete.career.name}" excluída permanentemente.`)
      setDeleteModalOpen(false)
      setCareerToDelete(null)
      await loadCareers()
    } catch (err) {
      console.error('Erro ao deletar carreira:', err)
      toast.error('Falha ao excluir a carreira e seus dados.')
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <div className="space-y-8 animate-in fade-in duration-300 pb-16 max-w-7xl mx-auto px-4 md:px-6">
      {/* Banner Superior */}
      <div className="relative overflow-hidden rounded-2xl border border-border/40 bg-gradient-to-r from-card/90 via-card/50 to-background p-6 md:p-8 backdrop-blur shadow-2xl">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6 relative z-10">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-xs uppercase font-mono tracking-widest text-primary font-semibold">
                APEX GP MANAGER 2.0 · GERENCIADOR DE SAVEGAMES
              </span>
              <Badge
                variant="outline"
                className="text-[10px] font-mono border-primary/40 text-primary"
              >
                CAREERS-MGMT
              </Badge>
            </div>
            {isAdmin && (
              <div className="p-3 mb-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 flex items-center justify-between gap-3 text-xs font-mono">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-rose-400" />
                  <span>Perfil Administrativo Ativo · Cota de Carreiras Ilimitada</span>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate('/admin')}
                  className="text-xs h-7 text-rose-300 hover:text-white"
                >
                  Painel Geral &rarr;
                </Button>
              </div>
            )}
            <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-foreground flex items-center gap-3">
              Minhas Carreiras
            </h1>
            <p className="text-sm text-muted-foreground max-w-2xl">
              Administre suas campanhas ativas. Carregue um savegame para continuar sua jornada,
              force o salvamento de dados ou exclua carreiras que não deseja mais manter.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={loadCareers}
              disabled={refreshing}
              className="border-border/60 hover:bg-card"
            >
              <RefreshCw className={`w-4 h-4 mr-2 ${refreshing ? 'animate-spin' : ''}`} />
              Atualizar
            </Button>
            <Button
              asChild
              className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold shadow-lg shadow-primary/20"
            >
              <Link to="/carreira/nova">
                <Plus className="w-4 h-4 mr-2" /> Nova Carreira
              </Link>
            </Button>
          </div>
        </div>

        {summaries.length >= maxCareersAllowed && (
          <div className="mt-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex items-center justify-between gap-2">
            <span>
              <strong>Limite de Carreiras Atingido:</strong> Você possui {summaries.length}{' '}
              carreira(s) ativa(s). O limite para criação no seu plano é de {maxCareersAllowed}{' '}
              carreira(s). Todas as suas carreiras existentes continuam 100% disponíveis para jogar.
            </span>
          </div>
        )}

        {/* Resumo de capacidade / plano */}
        <div className="mt-6 pt-4 border-t border-border/40 flex flex-wrap items-center justify-between gap-4 text-xs font-mono text-muted-foreground">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-primary" />
            <span>
              Total de Carreiras Ativas:{' '}
              <strong className="text-foreground">{summaries.length}</strong>
              {' / '}
              <strong className="text-foreground">{maxCareersAllowed}</strong>
              {summaries.length > maxCareersAllowed && (
                <span className="text-amber-400 ml-1.5 text-[11px]">
                  (Carreiras existentes preservadas)
                </span>
              )}
            </span>
          </div>
          <div className="flex items-center gap-3 text-muted-foreground">
            <div className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-primary" />
              <span>
                Cota do Plano:{' '}
                <strong className="text-foreground">
                  {maxCareersAllowed > 1 ? 'PREMIUM (5 carreiras)' : 'FREE (1 carreira)'}
                </strong>
              </span>
            </div>
            <Link
              to="/minha-conta/plano"
              className="text-xs text-primary hover:underline font-bold"
            >
              Consultar Meu Plano &rarr;
            </Link>
          </div>
        </div>
      </div>

      {/* Conteúdo Principal */}
      {loading ? (
        <div className="flex flex-col items-center justify-center min-h-[40vh] gap-3">
          <RefreshCw className="w-8 h-8 animate-spin text-primary" />
          <p className="text-sm font-mono text-muted-foreground">
            Carregando perfis e dados de telemetria das suas carreiras...
          </p>
        </div>
      ) : summaries.length === 0 ? (
        /* Estado Vazio Amigável */
        <div className="rounded-2xl border border-dashed border-border/60 bg-card/30 p-12 text-center space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center mx-auto text-primary">
            <Trophy className="w-8 h-8" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-xl font-bold text-foreground">Nenhuma carreira encontrada</h3>
            <p className="text-sm text-muted-foreground">
              Você ainda não possui nenhuma carreira criada no APEX GP Manager. Inicie sua jornada
              agora mesmo e assuma o comando de uma equipe oficial!
            </p>
          </div>
          <Button
            asChild
            size="lg"
            className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold shadow-lg shadow-primary/20"
          >
            <Link to="/carreira/nova">
              <Plus className="w-4 h-4 mr-2" /> Iniciar Primeira Carreira
            </Link>
          </Button>
        </div>
      ) : (
        /* Grid de Cards de Carreiras */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 min-w-0">
          {summaries.map((item) => {
            const {
              career,
              state,
              isActive,
              teamName,
              teamCode,
              engineName,
              driver1Name,
              driver2Name,
              seasonYear,
              currentRound,
              totalRounds,
              timeAgoText,
            } = item
            const isSaving = savingCareerId === career.id

            return (
              <div
                key={career.id}
                className={`relative rounded-2xl border p-6 backdrop-blur transition-all flex flex-col justify-between space-y-6 ${
                  isActive
                    ? 'border-primary/80 bg-card/80 ring-2 ring-primary/30 shadow-xl shadow-primary/10'
                    : 'border-border/50 bg-card/50 hover:border-border hover:bg-card/70'
                }`}
              >
                <div className="space-y-5">
                  {/* Cabeçalho do Card */}
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <img
                        src={assetsResolver.teamEmblem(career.managed_team_id)}
                        alt=""
                        className="w-14 h-14 rounded-xl border border-border/50 bg-black/40 p-1 object-cover"
                        onError={(e) => {
                          e.currentTarget.src = assets.branding.logo
                        }}
                      />
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-mono font-bold uppercase tracking-wider text-primary">
                            {teamCode}
                          </span>
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono bg-secondary text-secondary-foreground border border-border/40">
                            {career.universe_type}
                          </span>
                          {isActive && (
                            <Badge className="bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-[10px] px-2 py-0 gap-1 font-bold">
                              <CheckCircle2 className="w-3 h-3" /> CARREIRA ATIVA
                            </Badge>
                          )}
                        </div>
                        <h2 className="text-xl font-extrabold text-foreground tracking-tight mt-0.5">
                          {career.name}
                        </h2>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Equipe: <strong className="text-foreground">{teamName}</strong> · Motor:{' '}
                          {engineName}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Informações Esportivas e de Progresso */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl bg-black/30 border border-border/40">
                      <span className="text-[10px] font-mono uppercase text-muted-foreground block flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-primary" /> Temporada
                      </span>
                      <span className="text-base font-bold text-foreground">{seasonYear}</span>
                      <span className="text-[10px] font-mono text-muted-foreground block">
                        Etapa {currentRound} de {totalRounds}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-black/30 border border-border/40">
                      <span className="text-[10px] font-mono uppercase text-muted-foreground block flex items-center gap-1">
                        <Users className="w-3 h-3 text-primary" /> Pilotos Titulares
                      </span>
                      <span
                        className="text-xs font-bold text-foreground block truncate"
                        title={driver1Name}
                      >
                        1. {driver1Name}
                      </span>
                      <span
                        className="text-xs font-bold text-foreground block truncate"
                        title={driver2Name}
                      >
                        2. {driver2Name}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-black/30 border border-border/40 col-span-2 sm:col-span-1">
                      <span className="text-[10px] font-mono uppercase text-muted-foreground block flex items-center gap-1">
                        <CarFront className="w-3 h-3 text-primary" /> Finanças & Caixa
                      </span>
                      <span className="text-base font-bold text-emerald-400">
                        ${state ? (state.cash_balance / 1_000_000).toFixed(1) : '35.0'}M
                      </span>
                      <span className="text-[10px] font-mono text-muted-foreground block">
                        Moral: {state?.team_morale ?? 75}%
                      </span>
                    </div>
                  </div>
                </div>

                {/* Rodapé do Card com Ações */}
                <div className="pt-4 border-t border-border/40 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 text-xs font-mono text-muted-foreground">
                    <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                    <span>
                      Salvo: <strong>{timeAgoText}</strong>
                    </span>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {/* Botão Deletar */}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openDeleteModal(item)}
                      className="border-rose-500/30 text-rose-400 hover:bg-rose-500/10 hover:text-rose-300 font-mono text-xs"
                      title="Excluir carreira permanentemente"
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-1" /> Deletar
                    </Button>

                    {/* Botão Salvar (touchCareerSave) */}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleTouchSave(career.id, career.name)}
                      disabled={isSaving}
                      className="border-border/60 hover:bg-card font-mono text-xs"
                      title="Forçar atualização do timestamp de salvamento"
                    >
                      <Save className={`w-3.5 h-3.5 mr-1 ${isSaving ? 'animate-spin' : ''}`} />
                      {isSaving ? 'Salvando...' : 'Salvar'}
                    </Button>

                    {/* Botão Salvar cópia local para viagem (OFFLINE-01A) */}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleSaveLocalCopy(career.id, career.name)}
                      disabled={savingLocalCareerId === career.id}
                      className="border-cyan-500/40 text-cyan-400 hover:bg-cyan-500/10 hover:text-cyan-300 font-mono text-xs"
                      title="Salva uma cópia dos dados desta carreira no IndexedDB deste navegador"
                    >
                      <HardDrive
                        className={`w-3.5 h-3.5 mr-1 ${
                          savingLocalCareerId === career.id ? 'animate-pulse text-cyan-300' : ''
                        }`}
                      />
                      {savingLocalCareerId === career.id
                        ? 'Gravando local...'
                        : 'Salvar cópia local para viagem'}
                    </Button>

                    {/* Botão Consultar cópia local (OFFLINE-02A) */}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleConsultLocalCopy(career.id)}
                      className="border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10 hover:text-emerald-300 font-mono text-xs"
                      title="Consulta a cópia local desta carreira sem internet (somente leitura)"
                    >
                      <Eye className="w-3.5 h-3.5 mr-1" />
                      Consultar cópia local
                    </Button>

                    {/* Botão Preparar arquivos do aplicativo (OFFLINE-01B-B1) */}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleOpenPreparePackageModal}
                      disabled={isPreparingPackage}
                      className="border-indigo-500/40 text-indigo-400 hover:bg-indigo-500/10 hover:text-indigo-300 font-mono text-xs"
                      title="Baixa e armazena os arquivos do aplicativo no Cache Storage deste dispositivo"
                    >
                      <Package
                        className={`w-3.5 h-3.5 mr-1 ${isPreparingPackage ? 'animate-pulse text-indigo-300' : ''}`}
                      />
                      {isPreparingPackage
                        ? 'Preparando arquivos...'
                        : 'Preparar arquivos do aplicativo'}
                    </Button>

                    {/* Botão Carregar */}
                    <Button
                      size="sm"
                      onClick={() => handleLoadCareer(career.id)}
                      className={`font-bold font-mono text-xs ${
                        isActive
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                          : 'bg-primary hover:bg-primary/90 text-primary-foreground'
                      }`}
                    >
                      <Play className="w-3.5 h-3.5 mr-1" />
                      {isActive ? 'Continuar' : 'Carregar'}
                    </Button>
                  </div>
                </div>

                {/* Painel Informativo da Cópia Local (OFFLINE-01A) */}
                {(() => {
                  const offStatus = offlineStatuses[career.id]
                  const meta = offStatus?.metadata
                  if (!meta) {
                    return (
                      <div className="pt-2 border-t border-border/20 flex items-center justify-between text-[11px] font-mono text-muted-foreground/70">
                        <span className="flex items-center gap-1.5">
                          <HardDrive className="w-3 h-3" />
                          Nenhuma cópia local persistida neste dispositivo.
                        </span>
                        <span>Revisão: —</span>
                      </div>
                    )
                  }

                  const formattedDate = new Date(meta.capturedAt).toLocaleString('pt-BR', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })

                  return (
                    <div className="pt-2.5 border-t border-border/30 space-y-1.5 text-[11px] font-mono">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-cyan-400 font-medium">
                          <CheckCircle className="w-3.5 h-3.5 text-cyan-400" />
                          <span>Cópia local gravada (Rev #{meta.localRevision})</span>
                        </div>
                        <span className="text-muted-foreground">
                          Capturado: <strong>{formattedDate}</strong>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-[10px]">
                        <span>
                          Temporada {meta.seasonYear} · Etapa {meta.currentRound}/{meta.totalRounds}
                        </span>
                        <span className="flex items-center gap-1">
                          <Database className="w-3 h-3 text-muted-foreground" />
                          Registros: {meta.recordCounts.seasons} temp,{' '}
                          {meta.recordCounts.season_events} ev, {meta.recordCounts.car_components}{' '}
                          peças, {meta.recordCounts.proceduralDrivers} novatos
                        </span>
                      </div>

                      {!meta.isComplete && meta.incompletionReasons && (
                        <div className="flex items-start gap-1.5 text-amber-400 text-[10px] bg-amber-500/10 p-1.5 rounded border border-amber-500/20">
                          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>Dados incompletos: {meta.incompletionReasons.join('; ')}</span>
                        </div>
                      )}

                      {/* Status dos Arquivos do App no Cache Storage (OFFLINE-01B-B1) */}
                      <div className="pt-1 flex items-center justify-between text-[10px] border-t border-border/20 text-muted-foreground">
                        <span className="flex items-center gap-1.5">
                          <Package className="w-3 h-3 text-indigo-400" />
                          <span>Pacote do app:</span>
                          {appPackageStatus?.isPrepared ? (
                            <strong className="text-emerald-400">
                              Armazenado ({appPackageStatus.cachedFilesCount} arquivos)
                            </strong>
                          ) : (
                            <span className="text-muted-foreground/70">
                              Não preparado neste dispositivo
                            </span>
                          )}
                        </span>
                        {appPackageStatus?.buildId && (
                          <span className="text-[9px] font-mono text-muted-foreground/60">
                            Build: {appPackageStatus.buildId}
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })()}
              </div>
            )
          })}
        </div>
      )}

      {/* Modal de Preparação dos Arquivos do Aplicativo (OFFLINE-01B-B1) */}
      <Dialog open={prepareModalOpen} onOpenChange={setPrepareModalOpen}>
        <DialogContent className="max-w-xl bg-card border-border/70 text-card-foreground">
          <DialogHeader>
            <div className="w-12 h-12 rounded-full bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 mb-2">
              <Package className="w-6 h-6" />
            </div>
            <DialogTitle className="text-xl font-extrabold text-foreground">
              Preparar Arquivos do Aplicativo
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground leading-relaxed pt-1">
              Baixa e valida os arquivos do build (HTML, scripts, folhas de estilo e recursos da
              casca) no Cache Storage deste navegador.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 font-mono text-xs">
            {/* Status Atual do Pacote */}
            <div className="p-3 rounded-xl bg-black/40 border border-border/50 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Status do pacote no dispositivo:</span>
                {appPackageStatus?.isPrepared ? (
                  <Badge className="bg-emerald-600/20 text-emerald-400 border-emerald-500/30 text-[10px]">
                    ARQUIVOS ARMAZENADOS
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-muted-foreground text-[10px]">
                    NÃO PREPARADO
                  </Badge>
                )}
              </div>
              {appPackageStatus?.cacheName && (
                <div className="text-[10px] text-muted-foreground flex justify-between">
                  <span>Cache: {appPackageStatus.cacheName}</span>
                  <span>{appPackageStatus.cachedFilesCount} arquivos</span>
                </div>
              )}
            </div>

            {/* Progresso de Download / Conferência */}
            {prepareProgress && (
              <div className="p-3.5 rounded-xl bg-indigo-500/5 border border-indigo-500/20 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-indigo-400">
                    {prepareProgress.phase === 'FETCHING_MANIFEST' && 'Lendo manifesto do build...'}
                    {prepareProgress.phase === 'DOWNLOADING' && 'Baixando e validando arquivos...'}
                    {prepareProgress.phase === 'VERIFYING' && 'Conferindo integridade no cache...'}
                    {prepareProgress.phase === 'COMPLETED' && 'Conferência concluída com sucesso!'}
                    {prepareProgress.phase === 'FAILED' && 'Falha na preparação do pacote.'}
                  </span>
                  <span>
                    {prepareProgress.processedFiles}/{prepareProgress.totalFiles} (
                    {prepareProgress.totalFiles > 0
                      ? Math.round(
                          (prepareProgress.processedFiles / prepareProgress.totalFiles) * 100,
                        )
                      : 0}
                    %)
                  </span>
                </div>

                {/* Barra de Progresso */}
                <div className="w-full bg-black/40 rounded-full h-2 overflow-hidden border border-border/30">
                  <div
                    className={`h-full transition-all duration-200 ${
                      prepareProgress.phase === 'FAILED'
                        ? 'bg-rose-500'
                        : prepareProgress.phase === 'COMPLETED'
                          ? 'bg-emerald-500'
                          : 'bg-indigo-500'
                    }`}
                    style={{
                      width: `${
                        prepareProgress.totalFiles > 0
                          ? Math.round(
                              (prepareProgress.processedFiles / prepareProgress.totalFiles) * 100,
                            )
                          : 0
                      }%`,
                    }}
                  />
                </div>

                {prepareProgress.currentUrl && prepareProgress.phase === 'DOWNLOADING' && (
                  <p className="text-[10px] text-muted-foreground truncate">
                    Baixando: {prepareProgress.currentUrl}
                  </p>
                )}

                {/* Exibição de Falhas por Arquivo */}
                {prepareProgress.fileErrors.length > 0 && (
                  <div className="mt-2 space-y-1 max-h-32 overflow-y-auto p-2 rounded bg-rose-500/10 border border-rose-500/20 text-rose-400 text-[10px]">
                    <div className="flex items-center gap-1 font-bold">
                      <AlertCircle className="w-3 h-3" />
                      <span>Falhas detectadas ({prepareProgress.fileErrors.length}):</span>
                    </div>
                    {prepareProgress.fileErrors.map((fe, idx) => (
                      <div key={idx} className="truncate">
                        • {fe.url}: {fe.error}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Mensagem de Aviso Oficial Obrigatória */}
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-[11px] leading-relaxed">
              <p>
                <strong>Nota:</strong> Arquivos do aplicativo armazenados neste dispositivo. A
                execução da carreira offline ainda não está habilitada.
              </p>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setPrepareModalOpen(false)}
              disabled={isPreparingPackage}
            >
              Fechar
            </Button>
            <Button
              onClick={handleStartPreparePackage}
              disabled={isPreparingPackage}
              className="font-bold bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              {isPreparingPackage ? (
                <>
                  <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> Preparando...
                </>
              ) : (
                <>
                  <Download className="w-4 h-4 mr-2" />
                  {appPackageStatus?.isPrepared
                    ? 'Reconferir / Atualizar Pacote'
                    : 'Iniciar Preparação'}
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Confirmação Explícita de Exclusão */}
      <Dialog open={deleteModalOpen} onOpenChange={setDeleteModalOpen}>
        <DialogContent className="max-w-md bg-card border-border/70 text-card-foreground">
          <DialogHeader>
            <div className="w-12 h-12 rounded-full bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-500 mb-2">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <DialogTitle className="text-xl font-extrabold text-foreground">
              Excluir Carreira Permanentemente?
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground leading-relaxed pt-1">
              Esta ação é <strong>irreversível</strong>. Todos os dados desta carreira — incluindo
              temporadas, histórico de GPs, contratos de pilotos, projetos de P&D, finanças e
              inventário de peças — serão excluídos em definitivo do banco de dados.
            </DialogDescription>
          </DialogHeader>

          {careerToDelete && (
            <div className="space-y-4 py-2">
              <div className="p-3 rounded-xl bg-black/40 border border-border/50 text-xs font-mono space-y-1">
                <p className="text-muted-foreground">Carreira alvo:</p>
                <p className="text-sm font-bold text-foreground">{careerToDelete.career.name}</p>
                <p className="text-[11px] text-muted-foreground">
                  Equipe: {careerToDelete.teamName} · Temporada {careerToDelete.seasonYear}
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="delete-confirm" className="text-xs font-semibold text-foreground">
                  Para autorizar, digite o nome da carreira (
                  <span className="text-rose-400 font-mono font-bold">
                    {careerToDelete.career.name}
                  </span>
                  ) ou a palavra{' '}
                  <span className="text-rose-400 font-mono font-bold">CONFIRMAR</span>:
                </Label>
                <Input
                  id="delete-confirm"
                  value={confirmationInput}
                  onChange={(e) => setConfirmationInput(e.target.value)}
                  placeholder={careerToDelete.career.name}
                  className="bg-black/40 border-border/60 font-mono text-sm"
                  autoFocus
                />
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => {
                setDeleteModalOpen(false)
                setCareerToDelete(null)
              }}
              disabled={isDeleting}
            >
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={
                isDeleting ||
                !careerToDelete ||
                (confirmationInput.trim().toLowerCase() !==
                  careerToDelete.career.name.trim().toLowerCase() &&
                  confirmationInput.trim().toUpperCase() !== 'CONFIRMAR')
              }
              className="font-bold bg-rose-600 hover:bg-rose-700"
            >
              {isDeleting ? (
                <>
                  <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> Excluindo dados...
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4 mr-2" /> Confirmar Exclusão
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
