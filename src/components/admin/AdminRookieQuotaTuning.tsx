/**
 * APEX GP Manager 2.0 — ROOKIE-FP-QUOTA-01A
 * Painel Administrativo de Parametrização da Cota de Pilotos Novatos em Treinos Livres
 */

import { useState, useEffect } from 'react'
import {
  GraduationCap,
  Save,
  CheckCircle2,
  AlertTriangle,
  History,
  ShieldAlert,
  Info,
  DollarSign,
  Car,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { toast } from 'sonner'
import {
  rookieQuotaConfigService,
  RookieQuotaConfigRecord,
  CANONICAL_ROOKIE_CONFIG,
} from '@/services/rookieQuotaConfigService'

export function AdminRookieQuotaTuning() {
  const [publishedConfig, setPublishedConfig] = useState<RookieQuotaConfigRecord | null>(null)
  const [configHistory, setConfigHistory] = useState<RookieQuotaConfigRecord[]>([])
  const [selectedMaxAge, setSelectedMaxAge] = useState<number>(
    CANONICAL_ROOKIE_CONFIG.defaultMaxAge,
  )
  const [selectedFineUsd, setSelectedFineUsd] = useState<number>(
    CANONICAL_ROOKIE_CONFIG.defaultFineUsd,
  )
  const [loading, setLoading] = useState(true)
  const [publishDialogOpen, setPublishDialogOpen] = useState(false)
  const [publishNotes, setPublishNotes] = useState('')
  const [isPublishing, setIsPublishing] = useState(false)

  const loadData = async (forceRefresh = false) => {
    try {
      setLoading(true)
      const current = await rookieQuotaConfigService.getPublishedConfig(forceRefresh)
      const list = await rookieQuotaConfigService.listConfigHistory()
      setPublishedConfig(current)
      setConfigHistory(list)
      setSelectedMaxAge(current.rookie_max_age ?? CANONICAL_ROOKIE_CONFIG.defaultMaxAge)
      setSelectedFineUsd(current.rookie_fp_fine_usd ?? CANONICAL_ROOKIE_CONFIG.defaultFineUsd)
    } catch (err) {
      console.error('[AdminRookieQuotaTuning] Erro ao carregar configurações de novatos:', err)
      toast.error('Não foi possível carregar a configuração de cotas de novatos.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const handleMaxAgeChange = (valStr: string) => {
    const val = parseInt(valStr, 10)
    if (!isNaN(val)) {
      setSelectedMaxAge(val)
    }
  }

  const handleFineChange = (valStr: string) => {
    const val = parseInt(valStr, 10)
    if (!isNaN(val)) {
      setSelectedFineUsd(val)
    }
  }

  const handleConfirmPublish = async () => {
    if (selectedMaxAge < 16 || selectedMaxAge > 40 || !Number.isInteger(selectedMaxAge)) {
      toast.error('O limite de idade deve ser um número inteiro plausível entre 16 e 40 anos.')
      return
    }
    if (selectedFineUsd < 0 || !Number.isInteger(selectedFineUsd)) {
      toast.error('O valor da multa deve ser um número inteiro maior ou igual a zero.')
      return
    }

    try {
      setIsPublishing(true)
      const published = await rookieQuotaConfigService.publishConfig({
        rookieMaxAge: selectedMaxAge,
        rookieFpFineUsd: selectedFineUsd,
        previousMaxAge: publishedConfig?.rookie_max_age,
        notes: publishNotes.trim() || undefined,
      })

      const list = await rookieQuotaConfigService.listConfigHistory()
      setConfigHistory(list)
      setPublishedConfig(published)
      setPublishDialogOpen(false)
      setPublishNotes('')
      toast.success(
        `Regulamento homologado com sucesso! Limite de novato: <= ${published.rookie_max_age} anos. Multa: US$ ${published.rookie_fp_fine_usd.toLocaleString('pt-BR')}.`,
      )
    } catch (err) {
      console.error('[AdminRookieQuotaTuning] Erro ao homologar publicação:', err)
      toast.error(
        err instanceof Error ? err.message : 'Falha ao publicar novo regulamento de novatos.',
      )
    } finally {
      setIsPublishing(false)
    }
  }

  const currentPublishedAge =
    publishedConfig?.rookie_max_age ?? CANONICAL_ROOKIE_CONFIG.defaultMaxAge
  const currentPublishedFine =
    publishedConfig?.rookie_fp_fine_usd ?? CANONICAL_ROOKIE_CONFIG.defaultFineUsd
  const isDirty = selectedMaxAge !== currentPublishedAge || selectedFineUsd !== currentPublishedFine
  const isValidAge =
    Number.isInteger(selectedMaxAge) && selectedMaxAge >= 16 && selectedMaxAge <= 40
  const isValidFine = Number.isInteger(selectedFineUsd) && selectedFineUsd >= 0

  return (
    <div className="rounded-xl border border-border/60 bg-card/60 p-6 backdrop-blur space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-border/40">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            <GraduationCap className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-extrabold text-white">
                Regulamento de Pilotos Novatos em TL
              </h2>
              <Badge
                variant="outline"
                className="text-[10px] font-mono border-emerald-500/40 text-emerald-400"
              >
                ROOKIE-FP-QUOTA-01A
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Definição própria do APEX: idade máxima permitida, obrigação de 2 sessões por carro (4
              por temporada) e multa projetada.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-stretch sm:self-auto justify-end">
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadData(true)}
            disabled={loading}
            className="text-xs font-mono h-8 border-border/40"
          >
            Recarregar
          </Button>

          <Button
            onClick={() => setPublishDialogOpen(true)}
            disabled={!isDirty || !isValidAge || !isValidFine || isPublishing}
            className="font-bold gap-2 bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-900/20 h-8 text-xs"
          >
            <Save className="w-3.5 h-3.5" />
            Publicar Alteração
          </Button>
        </div>
      </div>

      {/* Regras e status vigente */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl border border-border/40 bg-black/40 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-muted-foreground">Idade Máxima Vigente</span>
            <Badge className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-xs font-mono">
              ≤ {currentPublishedAge} anos
            </Badge>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Piloto é elegível quando possui idade menor ou igual ao limite na data da sessão e não é
            titular.
          </p>
        </div>

        <div className="p-4 rounded-xl border border-border/40 bg-black/40 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-muted-foreground">Obrigação por Equipe</span>
            <Badge variant="outline" className="text-xs font-mono text-blue-400 border-blue-500/30">
              4 participações
            </Badge>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Carro 1: 2 participações obrigatórias · Carro 2: 2 participações obrigatórias (sem
            compensação cruzada).
          </p>
        </div>

        <div className="p-4 rounded-xl border border-border/40 bg-black/40 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-muted-foreground">
              Multa Projetada por Falta
            </span>
            <Badge
              variant="outline"
              className="text-xs font-mono text-amber-400 border-amber-500/30"
            >
              US$ {currentPublishedFine.toLocaleString('pt-BR')}
            </Badge>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Parametrizado no regulamento. Cobrança efetiva prevista para o fechamento da temporada.
          </p>
        </div>
      </div>

      {/* Controles de edição */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
        {/* Controle 1: Idade máxima de novato */}
        <div className="p-5 rounded-xl border border-border/50 bg-black/30 space-y-4">
          <div className="flex items-center justify-between">
            <label className="text-sm font-bold text-white flex items-center gap-2">
              <GraduationCap className="w-4 h-4 text-emerald-400" />
              rookie_max_age (Limite de Idade)
            </label>
            <span className="text-xs font-mono text-muted-foreground">Faixa: [16 a 40 anos]</span>
          </div>

          <div className="flex items-center gap-3">
            <Input
              type="number"
              min={16}
              max={40}
              step={1}
              value={selectedMaxAge}
              onChange={(e) => handleMaxAgeChange(e.target.value)}
              className="font-mono text-lg font-bold text-center w-28 bg-black/60 border-border/50"
            />
            <span className="text-sm font-mono text-white">anos (inclusive)</span>
          </div>

          {!isValidAge && (
            <p className="text-xs text-red-400 flex items-center gap-1.5 font-mono">
              <AlertTriangle className="w-3.5 h-3.5" /> Valor inválido: informe um número inteiro
              entre 16 e 40 anos.
            </p>
          )}

          <p className="text-xs text-muted-foreground">
            O padrão regulamentar FIA APEX é <strong>22 anos</strong>. Qualquer alteração aqui só
            afetará novas sessões e carreiras criadas após a publicação; temporadas passadas ou
            encerradas permanecem inalteradas.
          </p>
        </div>

        {/* Controle 2: Multa por participação faltante */}
        <div className="p-5 rounded-xl border border-border/50 bg-black/30 space-y-4">
          <div className="flex items-center justify-between">
            <label className="text-sm font-bold text-white flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-amber-400" />
              rookie_fp_fine_usd (Multa Projetada)
            </label>
            <span className="text-xs font-mono text-muted-foreground">Por cota faltante</span>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-sm font-mono text-muted-foreground">US$</span>
            <Input
              type="number"
              min={0}
              step={10000}
              value={selectedFineUsd}
              onChange={(e) => handleFineChange(e.target.value)}
              className="font-mono text-lg font-bold text-center w-40 bg-black/60 border-border/50"
            />
          </div>

          {!isValidFine && (
            <p className="text-xs text-red-400 flex items-center gap-1.5 font-mono">
              <AlertTriangle className="w-3.5 h-3.5" /> Valor inválido: informe um número inteiro
              maior ou igual a zero.
            </p>
          )}

          <p className="text-xs text-muted-foreground">
            Padrão canônico de <strong>US$ 100.000</strong> por participação pendente. Nesta rodada
            o valor é apenas projetado e não debita saldo do jogador.
          </p>
        </div>
      </div>

      {/* Histórico de publicações */}
      {configHistory.length > 0 && (
        <div className="space-y-3 pt-2">
          <h3 className="text-xs font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <History className="w-3.5 h-3.5" /> Histórico de Homologações no PocketBase
          </h3>
          <div className="rounded-lg border border-border/40 overflow-hidden divide-y divide-border/20 text-xs font-mono">
            {configHistory.slice(0, 5).map((rec) => (
              <div
                key={rec.id}
                className="p-3 bg-black/30 flex items-center justify-between hover:bg-black/40 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <Badge
                    className={
                      rec.status === 'PUBLISHED'
                        ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-[10px]'
                        : 'bg-muted/30 text-muted-foreground border-border/30 text-[10px]'
                    }
                  >
                    {rec.status}
                  </Badge>
                  <span className="text-white font-bold">
                    ≤ {rec.rookie_max_age} anos · US${' '}
                    {rec.rookie_fp_fine_usd.toLocaleString('pt-BR')}
                  </span>
                  <span className="text-muted-foreground text-[11px] truncate max-w-xs">
                    {rec.notes || 'Sem observações.'}
                  </span>
                </div>
                <div className="text-right text-[10px] text-muted-foreground">
                  {rec.published_at ? new Date(rec.published_at).toLocaleString('pt-BR') : '—'}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Diálogo de confirmação */}
      <Dialog open={publishDialogOpen} onOpenChange={setPublishDialogOpen}>
        <DialogContent className="max-w-md bg-neutral-950 border-border text-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-white">
              <ShieldAlert className="w-5 h-5 text-emerald-400" />
              Confirmar Publicação Regulamentar
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              A alteração do regulamento criará uma nova versão homologada no PocketBase e arquivará
              a vigente.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs font-mono">
            <div className="p-3 rounded-lg border border-border/40 bg-black/50 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Limite Atual:</span>
                <span className="text-white">≤ {currentPublishedAge} anos</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Novo Limite Proposto:</span>
                <span className="text-emerald-400 font-bold">≤ {selectedMaxAge} anos</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Multa por Falta:</span>
                <span className="text-white font-bold">
                  US$ {selectedFineUsd.toLocaleString('pt-BR')}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-muted-foreground text-[11px]">
                Observações / Motivo da Publicação (opcional):
              </label>
              <Input
                placeholder="Ex.: Ajuste do limite de idade de novato para 22 anos..."
                value={publishNotes}
                onChange={(e) => setPublishNotes(e.target.value)}
                className="bg-black/60 border-border/50 text-xs"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setPublishDialogOpen(false)}
              disabled={isPublishing}
              className="text-xs"
            >
              Cancelar
            </Button>
            <Button
              onClick={handleConfirmPublish}
              disabled={isPublishing}
              className="text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white gap-1.5"
            >
              {isPublishing ? 'Publicando...' : 'Confirmar e Publicar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
