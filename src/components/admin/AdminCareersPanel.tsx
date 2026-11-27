// src/components/admin/AdminCareersPanel.tsx
// APEX GP Manager 2.0 — ADMIN-SUPERUSER-01: Lista Global de Carreiras e Diagnóstico Administrativo
//
// Regras obrigatórias:
// 1. Lista global de carreiras de todos os usuários:
//    - Usuário dono real (nome e e-mail)
//    - Nome da carreira e equipe gerenciada
//    - Temporada / rodada / pilotos / motor
//    - Data de criação e último salvamento
//    - Versão do save schema
// 2. Modo Administrador para diagnóstico/inspeção:
//    - Exibe banner explícito "Modo Administrador" e "Carreira pertencente a: [usuário]"
//    - Ownership preservado (career.user_id nunca transferido)
// 3. Permite ações administrativas:
//    - Abrir para diagnóstico
//    - Reparar dados / forçar autosave
//    - Resetar travas
//    - Auditoria automática via admin_audit_logs

import { useState, useEffect, useMemo } from 'react'
import {
  FolderOpen,
  Search,
  RefreshCw,
  Eye,
  Wrench,
  AlertTriangle,
  User,
  Shield,
  Clock,
  Sparkles,
  ExternalLink,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { toast } from 'sonner'
import { careerService, type GlobalCareerItem } from '@/services/career'
import { logAdminAction } from '@/services/adminAuditService'
import { assetsResolver } from '@/services/assetsResolver'
import {
  runCareerUserScopingTestSuite,
  type CareerScopingTestCaseResult,
} from '@/data/careerUserScopingTestSuite'

export function AdminCareersPanel() {
  const navigate = useNavigate()
  const [careers, setCareers] = useState<GlobalCareerItem[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [search, setSearch] = useState('')
  const [testResults, setTestResults] = useState<CareerScopingTestCaseResult[]>([])
  const [runningTests, setRunningTests] = useState(false)

  // Modal de Diagnóstico / Modo Administrador
  const [inspectCareer, setInspectCareer] = useState<GlobalCareerItem | null>(null)
  const [inspectState, setInspectState] = useState<Record<string, unknown> | null>(null)
  const [inspectLoading, setInspectLoading] = useState(false)

  // Modal de Ação Destrutiva / Reparação
  const [repairModalCareer, setRepairModalCareer] = useState<GlobalCareerItem | null>(null)
  const [repairReason, setRepairReason] = useState('')
  const [repairLoading, setRepairLoading] = useState(false)

  const loadData = async () => {
    try {
      const data = await careerService.listAllGlobalCareers()
      setCareers(data)
    } catch (err) {
      console.error(err)
      toast.error('Erro ao listar catálogo global de carreiras.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const handleRefresh = async () => {
    setRefreshing(true)
    await loadData()
    toast.success('Lista global de carreiras atualizada.')
  }

  const handleRunScopingTests = () => {
    setRunningTests(true)
    try {
      const res = runCareerUserScopingTestSuite()
      setTestResults(res)
      const passed = res.filter((r) => r.status === 'PASS').length
      if (passed === res.length) {
        toast.success(`Suíte CAREER-USER-SCOPING-01 aprovada: ${passed}/${res.length} PASS`)
      } else {
        toast.error(`Suíte com falhas: ${passed}/${res.length} PASS`)
      }
    } catch (err) {
      toast.error('Erro ao executar testes de escopo.')
    } finally {
      setRunningTests(false)
    }
  }

  // Filtragem
  const filteredCareers = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return careers
    return careers.filter(
      (c) =>
        c.career.name.toLowerCase().includes(term) ||
        c.userName.toLowerCase().includes(term) ||
        c.userEmail.toLowerCase().includes(term) ||
        c.teamName.toLowerCase().includes(term) ||
        c.teamCode.toLowerCase().includes(term),
    )
  }, [careers, search])

  // Abrir Diagnóstico da Carreira (Auditado)
  const handleOpenDiagnostics = async (item: GlobalCareerItem) => {
    setInspectCareer(item)
    setInspectLoading(true)
    setInspectState(null)

    // Auditoria obrigatória
    void logAdminAction({
      action: 'VIEW_CAREER',
      targetUserId: item.career.user_id,
      targetUserEmail: item.userEmail,
      careerId: item.career.id,
      reason: 'Diagnóstico administrativo da carreira',
      beforeState: { careerId: item.career.id, owner: item.userEmail },
    })

    try {
      const st = await careerService.getCareerState(item.career.id)
      setInspectState(st as unknown as Record<string, unknown>)
    } catch (err) {
      console.warn('Erro ao carregar estado de diagnóstico:', err)
    } finally {
      setInspectLoading(false)
    }
  }

  // Confirmar Reparo / Desbloqueio (Auditado)
  const handleConfirmRepair = async () => {
    if (!repairModalCareer) return
    setRepairLoading(true)

    try {
      // Força touch no savegame
      await careerService.touchCareerSave(repairModalCareer.career.id)

      // Registrar no audit log
      await logAdminAction({
        action: 'REPAIR_CAREER',
        targetUserId: repairModalCareer.career.user_id,
        targetUserEmail: repairModalCareer.userEmail,
        careerId: repairModalCareer.career.id,
        reason: repairReason.trim() || 'Reparação de integridade e autosave pelo Superadmin',
        afterState: { updated: new Date().toISOString() },
      })

      toast.success(
        `Carreira "${repairModalCareer.career.name}" reparada e sincronizada com sucesso!`,
      )
      setRepairModalCareer(null)
      setRepairReason('')
      await loadData()
    } catch (err) {
      console.error(err)
      toast.error('Falha ao executar reparo da carreira.')
    } finally {
      setRepairLoading(false)
    }
  }

  return (
    <div className="space-y-6 animate-in fade-in">
      {/* 1. Header do Painel Global */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 p-4 rounded-xl border border-border/50 bg-card/60 backdrop-blur">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono uppercase tracking-widest text-primary font-bold">
              SUPERADMIN · CONTROLE GLOBAL
            </span>
            <Badge className="bg-rose-500/20 text-rose-400 border border-rose-500/30 text-[10px] font-mono">
              MODO ADMINISTRADOR
            </Badge>
          </div>
          <h2 className="text-xl font-extrabold text-white">Catálogo Global de Carreiras</h2>
          <p className="text-xs text-muted-foreground">
            Acesso administrativo a todos os savegames do sistema. O ownership original é
            estritamente preservado.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="outline" className="font-mono text-xs px-3 py-1">
            Total no Sistema: {careers.length}
          </Badge>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRunScopingTests}
            disabled={runningTests}
            className="text-xs font-mono gap-1.5 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10"
          >
            <Shield className="w-3.5 h-3.5" />
            {runningTests ? 'Testando...' : 'Validar Isolamento (RLS)'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing || loading}
            className="text-xs font-mono gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
        </div>
      </div>

      {/* Card de Resultados da Suíte de Isolamento (Quando executada) */}
      {testResults.length > 0 && (
        <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-950/20 backdrop-blur space-y-3 font-mono text-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-emerald-400" />
              <span className="font-bold text-emerald-300">
                SUÍTE CAREER-USER-SCOPING-01 (ISOLAMENTO DE CARREIRAS)
              </span>
            </div>
            <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/40 text-[10px]">
              {testResults.filter((r) => r.status === 'PASS').length}/{testResults.length} PASS
            </Badge>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
            {testResults.map((t) => (
              <div
                key={t.id}
                className="p-2.5 rounded-lg bg-black/40 border border-emerald-500/20 flex flex-col justify-between gap-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-white text-[11px]">
                    [{t.id}] {t.name}
                  </span>
                  <Badge
                    className={
                      t.status === 'PASS'
                        ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30 text-[9px]'
                        : 'bg-rose-500/20 text-rose-400 border-rose-500/30 text-[9px]'
                    }
                  >
                    {t.status}
                  </Badge>
                </div>
                <p className="text-[10px] text-muted-foreground">{t.details}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. Barra de Busca */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Buscar por usuário, e-mail, nome da carreira ou equipe..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9 bg-black/40 border-border/60 text-xs font-mono"
        />
      </div>

      {/* 3. Tabela Global de Carreiras */}
      <div className="rounded-xl border border-border/60 bg-card/60 backdrop-blur overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-black/50 border-b border-border/50 text-[11px] text-muted-foreground uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Usuário Proprietário</th>
                <th className="py-3 px-4">Carreira / Equipe</th>
                <th className="py-3 px-4">Temporada / Rodada</th>
                <th className="py-3 px-4">Pilotos / Motor</th>
                <th className="py-3 px-4">Último Acesso</th>
                <th className="py-3 px-4">Schema</th>
                <th className="py-3 px-4 text-right">Ações ADM</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/30">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-muted-foreground">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-primary" />
                    Carregando catálogo global de carreiras...
                  </td>
                </tr>
              ) : filteredCareers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted-foreground">
                    Nenhuma carreira encontrada para o filtro informado.
                  </td>
                </tr>
              ) : (
                filteredCareers.map((c) => (
                  <tr key={c.career.id} className="hover:bg-white/[0.02] transition-colors">
                    {/* Proprietário */}
                    <td className="py-3.5 px-4">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-primary" />
                          <span className="font-bold text-white">{c.userName}</span>
                        </div>
                        <span className="text-[10px] text-muted-foreground block">
                          {c.userEmail}
                        </span>
                      </div>
                    </td>

                    {/* Carreira & Equipe */}
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <img
                          src={assetsResolver.teamEmblem(c.career.managed_team_id)}
                          alt=""
                          className="w-7 h-7 rounded object-contain bg-black/40 border border-border/40 p-0.5"
                        />
                        <div>
                          <p className="font-bold text-white">{c.career.name}</p>
                          <p className="text-[10px] text-muted-foreground">
                            {c.teamName} ({c.teamCode}) · {c.career.universe_type}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Temporada / Rodada */}
                    <td className="py-3.5 px-4">
                      <Badge variant="outline" className="font-mono text-[10px]">
                        Ano {c.seasonYear} · R{c.currentRound}/{c.totalRounds}
                      </Badge>
                    </td>

                    {/* Pilotos / Motor */}
                    <td className="py-3.5 px-4 text-[11px]">
                      <p className="text-white truncate">
                        {c.driver1Name} / {c.driver2Name}
                      </p>
                      <p className="text-[10px] text-muted-foreground truncate">{c.engineName}</p>
                    </td>

                    {/* Último salvamento */}
                    <td className="py-3.5 px-4 text-muted-foreground text-[11px]">
                      {c.lastSavedAt ? new Date(c.lastSavedAt).toLocaleDateString('pt-BR') : '-'}
                    </td>

                    {/* Versão */}
                    <td className="py-3.5 px-4">
                      <Badge className="bg-primary/10 text-primary border-primary/20 text-[9px]">
                        {c.version}
                      </Badge>
                    </td>

                    {/* Ações */}
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleOpenDiagnostics(c)}
                          className="h-7 px-2 text-[10px] font-mono gap-1"
                          title="Abrir em Modo Administrador para diagnóstico"
                        >
                          <Eye className="w-3 h-3 text-blue-400" /> Diagnóstico
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setRepairModalCareer(c)
                            setRepairReason('')
                          }}
                          className="h-7 px-2 text-[10px] font-mono gap-1 text-amber-400 border-amber-500/30 hover:bg-amber-500/10"
                          title="Reparar integridade ou forçar sincronização"
                        >
                          <Wrench className="w-3 h-3" /> Reparar
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. MODAL DE DIAGNÓSTICO / MODO ADMINISTRADOR */}
      <Dialog open={!!inspectCareer} onOpenChange={(open) => !open && setInspectCareer(null)}>
        <DialogContent className="technical-panel max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <Badge className="bg-rose-500/20 text-rose-400 border border-rose-500/30 text-[10px] font-mono flex items-center gap-1">
                <Shield className="w-3 h-3" /> Modo Administrador
              </Badge>
            </div>
            <DialogTitle className="text-white text-lg flex items-center gap-2 mt-1">
              Diagnóstico: {inspectCareer?.career.name}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Carreira pertencente a:{' '}
              <strong className="text-white">{inspectCareer?.userName}</strong> (
              {inspectCareer?.userEmail})
            </DialogDescription>
          </DialogHeader>

          {inspectLoading ? (
            <div className="py-12 text-center text-muted-foreground font-mono text-xs">
              <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-primary" />
              Carregando dados de telemetria da carreira...
            </div>
          ) : inspectCareer ? (
            <div className="space-y-4 py-2 text-xs font-mono">
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 space-y-1">
                <div className="flex items-center gap-2 font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  Ownership Preservado
                </div>
                <p className="text-[11px] leading-relaxed">
                  Você está visualizando os dados técnicos em modo de auditoria administrativa. O
                  proprietário original da carreira permanece inalterado (
                  {inspectCareer.career.user_id}).
                </p>
              </div>

              {/* Detalhes da Carreira */}
              <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-black/40 border border-border/50">
                <div>
                  <span className="text-muted-foreground block text-[10px]">ID DA CARREIRA:</span>
                  <span className="text-white font-bold">{inspectCareer.career.id}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">
                    USER_ID PROPRIETÁRIO:
                  </span>
                  <span className="text-white font-bold">{inspectCareer.career.user_id}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">
                    EQUIPE GERENCIADA:
                  </span>
                  <span className="text-white font-bold">
                    {inspectCareer.teamName} ({inspectCareer.teamCode})
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px]">UNIVERSO & ANO:</span>
                  <span className="text-white font-bold">
                    {inspectCareer.career.universe_type} · {inspectCareer.seasonYear}
                  </span>
                </div>
              </div>

              {/* Estado Financeiro / Teto */}
              {inspectState && (
                <div className="p-3 rounded-xl bg-black/40 border border-border/50 space-y-2">
                  <span className="text-primary font-bold block uppercase text-[10px]">
                    Telemetria Financeira e Integridade
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <span className="text-muted-foreground text-[10px] block">
                        Saldo em Caixa:
                      </span>
                      <span className="text-emerald-400 font-bold">
                        US$ {((inspectState.cash_balance as number) || 0).toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground text-[10px] block">Teto Gasto:</span>
                      <span className="text-amber-400 font-bold">
                        US$ {((inspectState.cost_cap_spent as number) || 0).toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground text-[10px] block">
                        Moral da Equipe:
                      </span>
                      <span className="text-white font-bold">
                        {(inspectState.team_morale as number) || 75}%
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : null}

          <DialogFooter className="flex items-center justify-between gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (inspectCareer) {
                  // Carrega a carreira no storage do admin e navega
                  careerService.setActiveCareer(inspectCareer.career.id)
                  toast.info(
                    `Carreira "${inspectCareer.career.name}" carregada no ambiente em Modo Administrador.`,
                  )
                  navigate('/carreira')
                }
              }}
              className="text-xs font-mono gap-1 text-primary border-primary/40 hover:bg-primary/10"
            >
              <ExternalLink className="w-3.5 h-3.5" /> Abrir no Hub de Carreira
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setInspectCareer(null)}
              className="text-xs font-mono"
            >
              Fechar Diagnóstico
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 5. MODAL DE REPARO / FORÇAR AUTOSAVE */}
      <Dialog
        open={!!repairModalCareer}
        onOpenChange={(open) => !open && setRepairModalCareer(null)}
      >
        <DialogContent className="technical-panel max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-white">
              <Wrench className="w-5 h-5 text-amber-400" /> Reparar Integridade da Carreira
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Esta ação força a atualização de timestamps, revalidação e persistência dos snapshots
              sem alterar o proprietário original.
            </DialogDescription>
          </DialogHeader>

          {repairModalCareer && (
            <div className="space-y-3 py-2 text-xs font-mono">
              <div className="p-3 rounded-lg bg-black/40 border border-border/50 space-y-1">
                <p className="text-white font-bold">{repairModalCareer.career.name}</p>
                <p className="text-muted-foreground text-[11px]">
                  Proprietário: {repairModalCareer.userName} ({repairModalCareer.userEmail})
                </p>
              </div>

              <div>
                <label className="text-muted-foreground text-[10px] block mb-1">
                  Justificativa da Ação (Auditada):
                </label>
                <Input
                  placeholder="Ex: Correção de travamento ou integridade pós-sessão"
                  value={repairReason}
                  onChange={(e) => setRepairReason(e.target.value)}
                  className="bg-black/50 border-border/60 text-xs font-mono"
                />
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRepairModalCareer(null)}
              disabled={repairLoading}
              className="text-xs font-mono"
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={handleConfirmRepair}
              disabled={repairLoading}
              className="bg-amber-600 hover:bg-amber-500 text-black font-bold text-xs font-mono"
            >
              {repairLoading ? 'Reparando...' : 'Confirmar Reparo'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
