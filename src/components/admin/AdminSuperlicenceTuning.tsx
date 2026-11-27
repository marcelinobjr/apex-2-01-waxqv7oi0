/**
 * APEX GP Manager 2.0 — ACADEMY-01C1 (BLOCO B2)
 * AdminSuperlicenceTuning.tsx
 *
 * Painel Administrativo de Parametrização da Superlicença e Quilometragem Homologada FIA APEX.
 * Integrado à coleção superlicence_config (migração 0037).
 *
 * Parâmetros canônicos:
 * - Idade mínima TL1 (default 17)
 * - Km mínimo TL1 (default 300)
 * - Idade mínima Superlicença (default 17)
 * - Km mínimo Superlicença (default 1.200)
 * - Taxa regulamentar da Superlicença (default US$ 50.000)
 * - Idade máxima da Academia inclusive (default 22)
 *
 * Regras:
 * - Alterações valem para temporadas futuras (snapshot regulamentar por temporada);
 * - NÃO modifica retroativamente licenças já emitidas nem cobranças concluídas;
 * - Toda publicação passa por superlicence_config/superlicenceConfigService.
 */

import { useState, useEffect } from 'react'
import {
  ShieldCheck,
  Save,
  History,
  ShieldAlert,
  AlertTriangle,
  DollarSign,
  Gauge,
  Calendar,
  CheckCircle2,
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
  superlicenceConfigService,
  type SuperlicenceConfigRecord,
} from '@/services/superlicenceConfigService'
import { SUPERLICENCE_REGULATORY_CONFIG } from '@/services/superlicenceService'

export function AdminSuperlicenceTuning() {
  const [publishedConfig, setPublishedConfig] = useState<SuperlicenceConfigRecord | null>(null)
  const [configHistory, setConfigHistory] = useState<SuperlicenceConfigRecord[]>([])

  const [minAgeFp, setMinAgeFp] = useState<number>(
    SUPERLICENCE_REGULATORY_CONFIG.minAgeProvisionalFp,
  )
  const [minKmFp, setMinKmFp] = useState<number>(SUPERLICENCE_REGULATORY_CONFIG.minKmProvisionalFp)
  const [minAgeSl, setMinAgeSl] = useState<number>(
    SUPERLICENCE_REGULATORY_CONFIG.minAgeFullSuperlicence,
  )
  const [minKmSl, setMinKmSl] = useState<number>(
    SUPERLICENCE_REGULATORY_CONFIG.minKmFullSuperlicence,
  )
  const [feeUsd, setFeeUsd] = useState<number>(SUPERLICENCE_REGULATORY_CONFIG.superlicenceFeeUsd)
  const [academyMaxAge, setAcademyMaxAge] = useState<number>(
    SUPERLICENCE_REGULATORY_CONFIG.academyMaxAgeInclusive,
  )

  const [loading, setLoading] = useState(true)
  const [publishDialogOpen, setPublishDialogOpen] = useState(false)
  const [publishNotes, setPublishNotes] = useState('')
  const [isPublishing, setIsPublishing] = useState(false)

  const loadData = async (forceRefresh = false) => {
    try {
      setLoading(true)
      const current = await superlicenceConfigService.getPublishedConfig(forceRefresh)
      const list = await superlicenceConfigService.listConfigHistory()
      setPublishedConfig(current)
      setConfigHistory(list)

      setMinAgeFp(
        current.min_age_provisional_fp ?? SUPERLICENCE_REGULATORY_CONFIG.minAgeProvisionalFp,
      )
      setMinKmFp(current.min_km_provisional_fp ?? SUPERLICENCE_REGULATORY_CONFIG.minKmProvisionalFp)
      setMinAgeSl(
        current.min_age_full_superlicence ?? SUPERLICENCE_REGULATORY_CONFIG.minAgeFullSuperlicence,
      )
      setMinKmSl(
        current.min_km_full_superlicence ?? SUPERLICENCE_REGULATORY_CONFIG.minKmFullSuperlicence,
      )
      setFeeUsd(current.superlicence_fee_usd ?? SUPERLICENCE_REGULATORY_CONFIG.superlicenceFeeUsd)
      setAcademyMaxAge(
        current.academy_max_age_inclusive ?? SUPERLICENCE_REGULATORY_CONFIG.academyMaxAgeInclusive,
      )
    } catch (err) {
      console.error(
        '[AdminSuperlicenceTuning] Erro ao carregar configurações de Superlicença:',
        err,
      )
      toast.error('Não foi possível carregar a configuração de Superlicença.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const handleConfirmPublish = async () => {
    if (minAgeFp < 15 || minAgeFp > 25 || !Number.isInteger(minAgeFp)) {
      toast.error('A idade mínima para TL1 deve ser um número inteiro entre 15 e 25 anos.')
      return
    }
    if (minKmFp < 100 || minKmFp > 2000 || !Number.isInteger(minKmFp)) {
      toast.error('O km mínimo para TL1 deve ser um número inteiro entre 100 e 2.000 km.')
      return
    }
    if (minAgeSl < 15 || minAgeSl > 25 || !Number.isInteger(minAgeSl)) {
      toast.error('A idade mínima para Superlicença deve ser um número inteiro entre 15 e 25 anos.')
      return
    }
    if (minKmSl < 300 || minKmSl > 5000 || !Number.isInteger(minKmSl)) {
      toast.error('O km mínimo para Superlicença deve ser um número inteiro entre 300 e 5.000 km.')
      return
    }
    if (feeUsd < 0 || !Number.isInteger(feeUsd)) {
      toast.error('A taxa da Superlicença deve ser um número inteiro maior ou igual a zero.')
      return
    }
    if (academyMaxAge < 18 || academyMaxAge > 30 || !Number.isInteger(academyMaxAge)) {
      toast.error('A idade máxima da Academia deve ser um número inteiro entre 18 e 30 anos.')
      return
    }

    try {
      setIsPublishing(true)
      const published = await superlicenceConfigService.publishConfig({
        minAgeProvisionalFp: minAgeFp,
        minKmProvisionalFp: minKmFp,
        minAgeFullSuperlicence: minAgeSl,
        minKmFullSuperlicence: minKmSl,
        superlicenceFeeUsd: feeUsd,
        academyMaxAgeInclusive: academyMaxAge,
        notes: publishNotes.trim() || undefined,
      })

      const list = await superlicenceConfigService.listConfigHistory()
      setConfigHistory(list)
      setPublishedConfig(published)
      setPublishDialogOpen(false)
      setPublishNotes('')
      toast.success(
        `Regulamento FIA homologado! TL1 (${published.min_age_provisional_fp}a/${published.min_km_provisional_fp}km) · Superlicença (${published.min_age_full_superlicence}a/${published.min_km_full_superlicence}km, US$ ${published.superlicence_fee_usd.toLocaleString('pt-BR')}).`,
      )
    } catch (err) {
      console.error('[AdminSuperlicenceTuning] Erro ao homologar publicação:', err)
      toast.error(
        err instanceof Error ? err.message : 'Falha ao publicar novo regulamento de Superlicença.',
      )
    } finally {
      setIsPublishing(false)
    }
  }

  const curAgeFp =
    publishedConfig?.min_age_provisional_fp ?? SUPERLICENCE_REGULATORY_CONFIG.minAgeProvisionalFp
  const curKmFp =
    publishedConfig?.min_km_provisional_fp ?? SUPERLICENCE_REGULATORY_CONFIG.minKmProvisionalFp
  const curAgeSl =
    publishedConfig?.min_age_full_superlicence ??
    SUPERLICENCE_REGULATORY_CONFIG.minAgeFullSuperlicence
  const curKmSl =
    publishedConfig?.min_km_full_superlicence ??
    SUPERLICENCE_REGULATORY_CONFIG.minKmFullSuperlicence
  const curFee =
    publishedConfig?.superlicence_fee_usd ?? SUPERLICENCE_REGULATORY_CONFIG.superlicenceFeeUsd
  const curAcadAge =
    publishedConfig?.academy_max_age_inclusive ??
    SUPERLICENCE_REGULATORY_CONFIG.academyMaxAgeInclusive

  const isDirty =
    minAgeFp !== curAgeFp ||
    minKmFp !== curKmFp ||
    minAgeSl !== curAgeSl ||
    minKmSl !== curKmSl ||
    feeUsd !== curFee ||
    academyMaxAge !== curAcadAge

  const isValid =
    Number.isInteger(minAgeFp) &&
    minAgeFp >= 15 &&
    minAgeFp <= 25 &&
    Number.isInteger(minKmFp) &&
    minKmFp >= 100 &&
    minKmFp <= 2000 &&
    Number.isInteger(minAgeSl) &&
    minAgeSl >= 15 &&
    minAgeSl <= 25 &&
    Number.isInteger(minKmSl) &&
    minKmSl >= 300 &&
    minKmSl <= 5000 &&
    Number.isInteger(feeUsd) &&
    feeUsd >= 0 &&
    Number.isInteger(academyMaxAge) &&
    academyMaxAge >= 18 &&
    academyMaxAge <= 30

  return (
    <div className="rounded-xl border border-amber-500/40 bg-card/60 p-6 backdrop-blur space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-border/40">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-extrabold text-white">
                Regulamento de Superlicença & Quilometragem Homologada
              </h2>
              <Badge
                variant="outline"
                className="text-[10px] font-mono border-amber-500/40 text-amber-400"
              >
                MIG-0037 · BLOCO B2
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Parametrização central FIA APEX: Autorização TL1, Superlicença Completa, taxa de
              emissão e permanência na Academia.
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
            disabled={!isDirty || !isValid || isPublishing}
            className="font-bold gap-2 bg-amber-600 hover:bg-amber-500 text-white shadow-md shadow-amber-900/20 h-8 text-xs"
          >
            <Save className="w-3.5 h-3.5" />
            Publicar Alteração
          </Button>
        </div>
      </div>

      {/* Cartões de Status Vigente */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl border border-border/40 bg-black/40 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-muted-foreground">Autorização TL1</span>
            <Badge className="bg-amber-500/20 text-amber-400 border border-amber-500/40 text-xs font-mono">
              ≥ {curAgeFp}a · {curKmFp} km
            </Badge>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Libera participação em TL1 e TL2 sem autorização de Quali ou GP.
          </p>
        </div>

        <div className="p-4 rounded-xl border border-border/40 bg-black/40 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-muted-foreground">Superlicença Plena</span>
            <Badge className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-xs font-mono">
              ≥ {curAgeSl}a · {curKmSl} km
            </Badge>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Libera Q1-Q3, Sprint e Grande Prêmio de forma definitiva e permanente.
          </p>
        </div>

        <div className="p-4 rounded-xl border border-border/40 bg-black/40 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-muted-foreground">Taxa de Emissão</span>
            <Badge className="bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 text-xs font-mono">
              US$ {curFee.toLocaleString('pt-BR')}
            </Badge>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Cobrança única canônica, conta no teto de gastos (DISCRETIONARY).
          </p>
        </div>

        <div className="p-4 rounded-xl border border-border/40 bg-black/40 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-muted-foreground">Teto de Idade Academia</span>
            <Badge className="bg-purple-500/20 text-purple-400 border border-purple-500/40 text-xs font-mono">
              ≤ {curAcadAge} anos
            </Badge>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Permanece na academia até esta idade inclusive; saída preserva km acumulados.
          </p>
        </div>
      </div>

      {/* Controles de Edição */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2">
        {/* Bloco 1: TL1 */}
        <div className="p-5 rounded-xl border border-border/50 bg-black/30 space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Gauge className="w-4 h-4 text-amber-400" />
            Parâmetros do TL1
          </h3>

          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-xs font-mono text-muted-foreground mb-1">
                <span>min_age_provisional_fp</span>
                <span>[15 a 25 anos]</span>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={15}
                  max={25}
                  value={minAgeFp}
                  onChange={(e) => setMinAgeFp(parseInt(e.target.value, 10) || 0)}
                  className="font-mono text-base font-bold text-center w-28 bg-black/60 border-border/50"
                />
                <span className="text-xs font-mono text-white">anos completos</span>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs font-mono text-muted-foreground mb-1">
                <span>min_km_provisional_fp</span>
                <span>[100 a 2.000 km]</span>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={100}
                  max={2000}
                  step={50}
                  value={minKmFp}
                  onChange={(e) => setMinKmFp(parseInt(e.target.value, 10) || 0)}
                  className="font-mono text-base font-bold text-center w-28 bg-black/60 border-border/50"
                />
                <span className="text-xs font-mono text-white">km homologados</span>
              </div>
            </div>
          </div>
        </div>

        {/* Bloco 2: Superlicença Completa */}
        <div className="p-5 rounded-xl border border-border/50 bg-black/30 space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            Parâmetros da Superlicença
          </h3>

          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-xs font-mono text-muted-foreground mb-1">
                <span>min_age_full_superlicence</span>
                <span>[15 a 25 anos]</span>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={15}
                  max={25}
                  value={minAgeSl}
                  onChange={(e) => setMinAgeSl(parseInt(e.target.value, 10) || 0)}
                  className="font-mono text-base font-bold text-center w-28 bg-black/60 border-border/50"
                />
                <span className="text-xs font-mono text-white">anos completos</span>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs font-mono text-muted-foreground mb-1">
                <span>min_km_full_superlicence</span>
                <span>[300 a 5.000 km]</span>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={300}
                  max={5000}
                  step={100}
                  value={minKmSl}
                  onChange={(e) => setMinKmSl(parseInt(e.target.value, 10) || 0)}
                  className="font-mono text-base font-bold text-center w-28 bg-black/60 border-border/50"
                />
                <span className="text-xs font-mono text-white">km homologados</span>
              </div>
            </div>
          </div>
        </div>

        {/* Bloco 3: Taxa e Academia */}
        <div className="p-5 rounded-xl border border-border/50 bg-black/30 space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-cyan-400" />
            Taxa & Teto Academia
          </h3>

          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-xs font-mono text-muted-foreground mb-1">
                <span>superlicence_fee_usd</span>
                <span>Taxa FIA (US$)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono text-muted-foreground">US$</span>
                <Input
                  type="number"
                  min={0}
                  step={5000}
                  value={feeUsd}
                  onChange={(e) => setFeeUsd(parseInt(e.target.value, 10) || 0)}
                  className="font-mono text-base font-bold text-center w-36 bg-black/60 border-border/50"
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs font-mono text-muted-foreground mb-1">
                <span>academy_max_age_inclusive</span>
                <span>[18 a 30 anos]</span>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={18}
                  max={30}
                  value={academyMaxAge}
                  onChange={(e) => setAcademyMaxAge(parseInt(e.target.value, 10) || 0)}
                  className="font-mono text-base font-bold text-center w-28 bg-black/60 border-border/50"
                />
                <span className="text-xs font-mono text-white">anos inclusive</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Regra de Imutabilidade */}
      <div className="p-3.5 rounded-lg bg-black/40 border border-border/30 text-xs text-muted-foreground flex items-start gap-2.5">
        <CheckCircle2 className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
        <div>
          <span className="font-semibold text-neutral-200">
            Regra de Proteção e Snapshots Regulamentares:
          </span>{' '}
          Alterações publicadas entram em vigor para novas temporadas e carreiras. Licenças já
          emitidas de forma definitiva, taxas debitadas e registros anteriores de quilometragem
          permanecem 100% preservados e imutáveis.
        </div>
      </div>

      {/* Histórico de Publicações */}
      {configHistory.length > 0 && (
        <div className="space-y-3 pt-2">
          <h3 className="text-xs font-mono uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <History className="w-3.5 h-3.5" /> Histórico de Homologações no PocketBase
            (superlicence_config)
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
                        ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40 text-[10px]'
                        : 'bg-muted/30 text-muted-foreground border-border/30 text-[10px]'
                    }
                  >
                    {rec.status}
                  </Badge>
                  <span className="text-white font-bold">
                    TL1: {rec.min_age_provisional_fp}a/{rec.min_km_provisional_fp}km · SL:{' '}
                    {rec.min_age_full_superlicence}a/{rec.min_km_full_superlicence}km · US${' '}
                    {rec.superlicence_fee_usd.toLocaleString('pt-BR')} · Acad: ≤{' '}
                    {rec.academy_max_age_inclusive}a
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
              <ShieldAlert className="w-5 h-5 text-amber-400" />
              Confirmar Publicação Regulamentar
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              A publicação homologará os novos parâmetros na coleção superlicence_config e arquivará
              a versão anterior.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs font-mono">
            <div className="p-3 rounded-lg border border-border/40 bg-black/50 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-muted-foreground">TL1 Requisitos:</span>
                <span className="text-amber-400 font-bold">
                  ≥ {minAgeFp} anos · {minKmFp} km
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Superlicença Requisitos:</span>
                <span className="text-emerald-400 font-bold">
                  ≥ {minAgeSl} anos · {minKmSl} km
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Taxa de Emissão:</span>
                <span className="text-cyan-400 font-bold">
                  US$ {feeUsd.toLocaleString('pt-BR')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Teto Academia:</span>
                <span className="text-purple-400 font-bold">≤ {academyMaxAge} anos</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-muted-foreground text-[11px]">
                Observações / Motivo da Publicação (opcional):
              </label>
              <Input
                placeholder="Ex.: Ajuste de taxa da Superlicença para US$ 50.000..."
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
              className="text-xs font-bold bg-amber-600 hover:bg-amber-500 text-white gap-1.5"
            >
              {isPublishing ? 'Publicando...' : 'Confirmar e Publicar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
