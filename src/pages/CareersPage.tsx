import { useEffect, useState, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Trophy,
  Plus,
  RefreshCw,
  Shield,
  AlertTriangle,
  CheckCircle2,
  Package,
  Download,
  AlertCircle,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { careerService, type CareerSummary } from '@/services/career'
import { isUserAdmin } from '@/services/authorizationService'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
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
import { offlineViewService } from '@/services/offlineViewService'
import {
  resolveUserEffectiveBenefit,
  type CommercialPlanCode,
} from '@/services/commercialPlanService'
import { teams } from '@/data/game'
import { CareerCard, type TeamsColorCatalog } from '@/components/careers/CareerCard'

/**
 * APEX-REDESIGN-01.08 — Minhas Carreiras (/carreiras).
 *
 * Camada de apresentação da tela "Gerenciador de savegames" sobre os
 * mecanismos existentes (listagem, retomada, salvamento com recibos, cópia
 * local OFFLINE-01A, consulta OFFLINE-02A, pacote de arquivos OFFLINE-01B-B1,
 * exclusão com confirmação por digitação) — nenhum handler novo de negócio.
 *
 * A faixa de plano usa resolveUserEffectiveBenefit (mesmo padrão do
 * DashboardPage) com fallback getMaxCareersAllowed — sem textos fixos
 * FREE/PREMIUM. Card individual: src/components/careers/CareerCard.tsx.
 */

/** Valor sentinela para cota ilimitada (mesmo padrão do DashboardPage). */
const UNLIMITED_SLOTS = 999999

export function CareersPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const isAdmin = isUserAdmin(user)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadError, setLoadError] = useState(false)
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

  // Plano efetivo (resolveUserEffectiveBenefit — mesmo padrão do DashboardPage)
  const [plan, setPlan] = useState<CommercialPlanCode | null>(null)
  const [slots, setSlots] = useState<number | null>(null)
  const [hasActiveCourtesy, setHasActiveCourtesy] = useState(false)

  // Fallback imediato enquanto o benefício efetivo não chegou
  const maxCareersAllowed = useMemo(() => {
    return getMaxCareersAllowed(user?.role)
  }, [user?.role])

  // Catálogo de cores das equipes vigentes (cor da linha vertical do card)
  const teamsCatalog: TeamsColorCatalog = useMemo(() => {
    const catalog: TeamsColorCatalog = {}
    for (const t of teams) {
      catalog[t.id] = { corPrimaria: t.corPrimaria }
    }
    return catalog
  }, [])

  const loadCareers = async () => {
    try {
      setRefreshing(true)
      setLoadError(false)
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
      setLoadError(true)
      toast.error('Erro ao carregar a lista de carreiras.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    loadCareers()
  }, [])

  // Benefício efetivo do usuário (administrative_grants / user_entitlements)
  useEffect(() => {
    const userId = user?.id
    if (!userId) return
    let ativo = true

    const carregarPlano = async () => {
      const fallback = getMaxCareersAllowed(user?.role)
      try {
        const benefit = await resolveUserEffectiveBenefit(userId)
        if (!ativo) return
        setPlan(benefit.effectivePlan)
        setSlots(benefit.maxCareers)
        setHasActiveCourtesy(benefit.hasActiveCourtesy)
      } catch {
        if (ativo) {
          setPlan(null)
          setSlots(fallback)
          setHasActiveCourtesy(false)
        }
      }
    }

    carregarPlano()
    return () => {
      ativo = false
    }
  }, [user?.id, user?.role])

  const limite = slots ?? maxCareersAllowed
  const limiteIlimitado = limite >= UNLIMITED_SLOTS
  const limiteAtingido = !limiteIlimitado && summaries.length >= limite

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

  const slotsLabel = limiteIlimitado ? 'Ilimitado' : `${summaries.length} de ${limite}`
  const planLabel = plan ? `PLANO ${plan}` : 'PLANO —'

  // Indicador gráfico de ocupação (slots do plano + carreiras acima da cota)
  const slotDots = limiteIlimitado
    ? []
    : Array.from({ length: Math.min(Math.max(limite, summaries.length), 20) })

  return (
    <div className="careers-page">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
        {/* ================= Cabeçalho — Gerenciador de Savegames ================= */}
        <header className="crs-header">
          <span className="crs-header__stripe" aria-hidden="true" />
          <span className="crs-header__indicators" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <i key={i} className="crs-header__dot" />
            ))}
          </span>

          <div className="crs-header__main">
            <p className="crs-header__eyebrow" translate="no">
              GERENCIADOR DE SAVEGAMES
            </p>
            {isAdmin && (
              <span className="crs-admin-note">
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                Perfil administrativo ativo · cota de carreiras ilimitada ·{' '}
                <Link to="/admin">Painel geral</Link>
              </span>
            )}
            <h1 className="crs-header__title">Minhas carreiras</h1>
            <p className="crs-header__subtitle">
              Gerencie seus universos, continue sua jornada ou inicie um novo desafio.
            </p>
          </div>

          <div className="crs-header__actions">
            <button
              type="button"
              className="crs-btn crs-btn--ghost"
              onClick={loadCareers}
              disabled={refreshing}
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Atualizar
            </button>
            <Link
              to="/carreira/nova"
              className="crs-btn crs-btn--primary"
              aria-disabled={limiteAtingido}
              aria-describedby={limiteAtingido ? 'crs-limite-aviso' : undefined}
              title={
                limiteAtingido
                  ? 'Todas as vagas do plano estão ocupadas — suas carreiras existentes continuam jogáveis'
                  : undefined
              }
              onClick={(e) => {
                if (limiteAtingido) {
                  e.preventDefault()
                  toast.error(
                    `Todas as ${limite} vaga(s) do seu plano estão ocupadas. Exclua uma carreira ou consulte seu plano para ampliar a cota.`,
                  )
                }
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> Nova carreira
            </Link>
          </div>
        </header>

        {/* ================= Faixa de utilização do plano ================= */}
        <div className="crs-plan-band">
          <div className="crs-plan-cell">
            <span className="crs-plan-cell__label">Total de carreiras ativas</span>
            <span className="crs-plan-cell__value crs-plan-cell__value--accent">
              {loading ? '…' : slotsLabel}
            </span>
            {!limiteIlimitado && (
              <span
                className="crs-slots"
                role="img"
                aria-label={`Ocupação: ${summaries.length} de ${limite} vagas`}
              >
                {slotDots.map((_, i) => (
                  <span
                    key={i}
                    className={`crs-slots__slot ${
                      i < summaries.length
                        ? i < limite
                          ? 'crs-slots__slot--filled'
                          : 'crs-slots__slot--overflow'
                        : ''
                    }`}
                  />
                ))}
              </span>
            )}
            <span
              id="crs-limite-aviso"
              className={
                limiteAtingido
                  ? 'crs-plan-cell__hint crs-plan-cell__hint--warn'
                  : 'crs-plan-cell__hint'
              }
            >
              {limiteAtingido
                ? 'Todas as vagas do plano estão ocupadas — suas carreiras existentes continuam 100% jogáveis.'
                : limiteIlimitado
                  ? 'Cota de carreiras ilimitada para o seu perfil.'
                  : 'Vagas disponíveis para novas carreiras neste plano.'}
            </span>
          </div>

          <div className="crs-plan-cell">
            <span className="crs-plan-cell__label">Cota do plano</span>
            <span className="crs-plan-cell__value">
              {plan ? `${plan}` : <span title="Cota provisória até a consulta do plano">—</span>}
            </span>
            <span className="crs-plan-cell__hint">
              {limiteIlimitado
                ? 'Limite de carreiras: ilimitado.'
                : `Limite de ${limite} carreira(s) simultânea(s).`}
              {hasActiveCourtesy ? ' Benefício por cortesia ativo.' : ''}
            </span>
            <Link to="/minha-conta/plano" className="crs-link">
              Consultar Meu Plano →
            </Link>
          </div>
        </div>

        {/* ================= Seção SEUS SAVEGAMES ================= */}
        <div className="crs-section-head">
          <div>
            <p className="crs-section-label">Seus savegames</p>
            <h2 className="crs-section-title">Escolha uma carreira para continuar</h2>
          </div>
          <span className="crs-section-count">
            {loading ? '…' : `${summaries.length} carreira(s)`}
          </span>
        </div>

        {/* ================= Conteúdo principal ================= */}
        {loading ? (
          <div className="crs-grid" aria-busy="true">
            <span className="sr-only" role="status">
              Carregando suas carreiras…
            </span>
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="crs-skeleton-card" aria-hidden="true" />
            ))}
          </div>
        ) : loadError ? (
          <div className="crs-error" role="alert">
            <AlertTriangle className="h-8 w-8" aria-hidden="true" />
            <h3 className="crs-error__title">Não foi possível carregar suas carreiras</h3>
            <p className="crs-error__text">
              Houve um problema de comunicação com o servidor ao buscar a lista de carreiras. Suas
              carreiras e seus dados continuam salvos — tente novamente.
            </p>
            <button
              type="button"
              className="crs-btn crs-btn--primary"
              onClick={loadCareers}
              disabled={refreshing}
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {refreshing ? 'Tentando…' : 'Tentar novamente'}
            </button>
          </div>
        ) : summaries.length === 0 ? (
          <div className="crs-empty">
            <span className="crs-empty__icon">
              <Trophy className="h-7 w-7" aria-hidden="true" />
            </span>
            <h3 className="crs-empty__title">Nenhuma carreira encontrada</h3>
            <p className="crs-empty__text">
              Você ainda não possui nenhuma carreira criada no APEX GP Manager. Inicie sua jornada
              agora mesmo e assuma o comando de uma equipe oficial!
            </p>
            <span className="crs-empty__hint">
              {limiteIlimitado
                ? 'Cota de carreiras ilimitada para o seu perfil.'
                : `Seu plano permite ${limite} carreira(s) simultânea(s).`}
            </span>
            <Link to="/carreira/nova" className="crs-btn crs-btn--primary">
              <Plus className="h-4 w-4" aria-hidden="true" /> Iniciar primeira carreira
            </Link>
          </div>
        ) : (
          <div className="crs-grid">
            {summaries.map((item) => (
              <CareerCard
                key={item.career.id}
                item={item}
                offlineStatus={offlineStatuses[item.career.id]}
                appPackageStatus={appPackageStatus}
                isSaving={savingCareerId === item.career.id}
                isSavingLocal={savingLocalCareerId === item.career.id}
                isPreparingPackage={isPreparingPackage}
                teamsCatalog={teamsCatalog}
                onLoad={handleLoadCareer}
                onSave={handleTouchSave}
                onSaveLocalCopy={(careerId) => handleSaveLocalCopy(careerId, item.career.name)}
                onConsultLocalCopy={handleConsultLocalCopy}
                onPreparePackage={handleOpenPreparePackageModal}
                onDelete={openDeleteModal}
              />
            ))}
          </div>
        )}
      </div>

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
                  <Badge className="bg-success/20 text-success border-success/40 text-[10px]">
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
              className="font-bold bg-special hover:bg-indigo-500 text-white"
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
            <div className="w-12 h-12 rounded-full bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-danger-text mb-2">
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
                  autoComplete="off"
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
              className="font-bold bg-rose-600 hover:bg-destructive/90"
            >
              {isDeleting ? (
                <>
                  <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> Excluindo dados...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 mr-2" /> Confirmar Exclusão
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
