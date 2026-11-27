// src/components/admin/AdminAuditPanel.tsx
// APEX GP Manager 2.0 — ADMIN-SUPERUSER-01: Visualizador de Logs de Auditoria Administrativa
//
// Exibe todas as ações administrativas gravadas:
// - Abertura de carreira alheia
// - Alteração de plano / concessão manual
// - Suspensão / reativação
// - Reparo de carreira
// - Alteração de papel / entitlement

import { useState, useEffect } from 'react'
import { ShieldCheck, RefreshCw, Clock, Search, User, FileText, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { listAdminAuditLogs, type AdminAuditRecord } from '@/services/adminAuditService'

export function AdminAuditPanel() {
  const [logs, setLogs] = useState<AdminAuditRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [search, setSearch] = useState('')

  const loadData = async () => {
    try {
      const data = await listAdminAuditLogs(100)
      setLogs(data)
    } catch (err) {
      console.error(err)
      toast.error('Erro ao listar logs de auditoria administrativa.')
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
    toast.success('Logs de auditoria administrativa atualizados.')
  }

  const filteredLogs = logs.filter((log) => {
    const term = search.trim().toLowerCase()
    if (!term) return true
    return (
      log.action.toLowerCase().includes(term) ||
      (log.admin_email || '').toLowerCase().includes(term) ||
      (log.target_user_email || '').toLowerCase().includes(term) ||
      (log.reason || '').toLowerCase().includes(term) ||
      (log.career_id || '').toLowerCase().includes(term)
    )
  })

  const getActionBadge = (action: string) => {
    switch (action) {
      case 'VIEW_CAREER':
        return (
          <Badge
            variant="outline"
            className="text-blue-400 border-blue-500/40 font-mono text-[10px]"
          >
            VIEW_CAREER
          </Badge>
        )
      case 'REPAIR_CAREER':
        return (
          <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/40 font-mono text-[10px]">
            REPAIR_CAREER
          </Badge>
        )
      case 'SUSPEND_USER':
        return (
          <Badge className="bg-red-500/20 text-red-400 border-red-500/40 font-mono text-[10px]">
            SUSPEND_USER
          </Badge>
        )
      case 'REACTIVATE_USER':
        return (
          <Badge className="bg-emerald-500/20 text-emerald-400 border-emerald-500/40 font-mono text-[10px]">
            REACTIVATE_USER
          </Badge>
        )
      case 'MANUAL_PREMIUM_GRANT':
        return (
          <Badge className="bg-purple-500/20 text-purple-400 border-purple-500/40 font-mono text-[10px]">
            MANUAL_PREMIUM_GRANT
          </Badge>
        )
      case 'CHANGE_ROLE':
        return (
          <Badge className="bg-rose-500/20 text-rose-400 border-rose-500/40 font-mono text-[10px]">
            CHANGE_ROLE
          </Badge>
        )
      default:
        return (
          <Badge variant="outline" className="font-mono text-[10px]">
            {action}
          </Badge>
        )
    }
  }

  return (
    <div className="space-y-6 animate-in fade-in">
      {/* 1. Header */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 p-4 rounded-xl border border-border/50 bg-card/60 backdrop-blur">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono uppercase tracking-widest text-primary font-bold">
              CONFORMIDADE E TRILHA DE AUDITORIA
            </span>
            <Badge className="bg-emerald-500/10 text-emerald-400 border-emerald-500/30 text-[10px] font-mono">
              IMUTÁVEL
            </Badge>
          </div>
          <h2 className="text-xl font-extrabold text-white">Auditoria Administrativa</h2>
          <p className="text-xs text-muted-foreground">
            Registro cronológico e imutável de todas as ações de privilégio executadas por
            administradores.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="outline" className="font-mono text-xs px-3 py-1">
            Eventos Registrados: {logs.length}
          </Badge>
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

      {/* 2. Barra de Busca */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Filtrar por ação, administrador, usuário alvo ou motivo..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9 bg-black/40 border-border/60 text-xs font-mono"
        />
      </div>

      {/* 3. Tabela de Logs */}
      <div className="rounded-xl border border-border/60 bg-card/60 backdrop-blur overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-black/50 border-b border-border/50 text-[11px] text-muted-foreground uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Data / Hora</th>
                <th className="py-3 px-4">Ação</th>
                <th className="py-3 px-4">Administrador</th>
                <th className="py-3 px-4">Alvo / Carreira</th>
                <th className="py-3 px-4">Motivo / Detalhes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/30">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-muted-foreground">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-primary" />
                    Carregando trilha de auditoria...
                  </td>
                </tr>
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-muted-foreground">
                    Nenhum registro de auditoria encontrado.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-3 px-4 text-muted-foreground whitespace-nowrap">
                      {new Date(log.created).toLocaleString('pt-BR')}
                    </td>
                    <td className="py-3 px-4">{getActionBadge(log.action)}</td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-primary" />
                        <span className="text-white font-bold">
                          {log.admin_email || log.admin_id}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      {log.target_user_email || log.target_user_id ? (
                        <p className="text-white truncate">
                          {log.target_user_email || log.target_user_id}
                        </p>
                      ) : (
                        <span className="text-zinc-500">-</span>
                      )}
                      {log.career_id && (
                        <p className="text-[10px] text-muted-foreground font-mono">
                          Carreira: {log.career_id}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-[11px] text-muted-foreground max-w-xs truncate">
                      {log.reason || 'Ação operacional do administrador'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
