import { useState } from 'react'
import {
  AlertTriangle,
  Server,
  Smartphone,
  GitMerge,
  ShieldAlert,
  ShieldCheck,
  Check,
  RefreshCw,
  Lock,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Label } from '@/components/ui/label'
import {
  type OfflineConflictDescriptor,
  type ResolveConflictParams,
} from '@/services/offlineConflictResolutionService'

export interface OfflineConflictResolutionModalProps {
  conflict: OfflineConflictDescriptor
  isOpen: boolean
  isResolving: boolean
  onClose: () => void
  onResolve: (params: ResolveConflictParams) => Promise<void>
}

export function OfflineConflictResolutionModal({
  conflict,
  isOpen,
  isResolving,
  onClose,
  onResolve,
}: OfflineConflictResolutionModalProps) {
  const [resolutionType, setResolutionType] = useState<
    'USE_SERVER' | 'USE_LOCAL' | 'MERGE_NON_SPORTING'
  >('USE_SERVER')

  // Mapeamento de escolha por campo para merge de metadados
  const [selectedFields, setSelectedFields] = useState<Record<string, 'LOCAL' | 'SERVER'>>(() => {
    const init: Record<string, 'LOCAL' | 'SERVER'> = {}
    if (conflict.fieldDiffs) {
      for (const f of conflict.fieldDiffs) {
        if (f.isMergeable) {
          init[f.fieldName] = 'SERVER'
        }
      }
    }
    return init
  })

  const handleFieldChoiceChange = (fieldName: string, choice: 'LOCAL' | 'SERVER') => {
    setSelectedFields((prev) => ({
      ...prev,
      [fieldName]: choice,
    }))
  }

  const handleConfirm = async () => {
    await onResolve({
      conflictId: conflict.conflictId,
      careerId: conflict.careerId,
      userId: conflict.userId,
      resolutionType,
      selectedFields: resolutionType === 'MERGE_NON_SPORTING' ? selectedFields : undefined,
    })
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !isResolving && onClose()}>
      <DialogContent className="max-w-2xl bg-card border-border/80 text-foreground p-6 max-h-[90vh] overflow-y-auto">
        <DialogHeader className="space-y-2 border-b border-border/40 pb-4">
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <AlertTriangle className="w-5 h-5" />
            </span>
            <DialogTitle className="text-lg font-bold font-mono tracking-tight">
              Resolver Conflito de Progresso
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-muted-foreground font-mono">
            Operação: <strong className="text-foreground">{conflict.operationType}</strong> ·
            Revisão local: #{conflict.localRevision}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 pt-2">
          {/* Classificação e Alerta Canônico */}
          {conflict.isSportingCritical ? (
            <div className="p-4 rounded-xl border border-destructive/40 bg-destructive/10 text-destructive text-xs space-y-2">
              <div className="flex items-center gap-2 font-bold text-sm">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                Conflito de Autoridade Esportiva Homologada
              </div>
              <p className="text-[11px] leading-relaxed text-destructive/90">
                Este conflito envolve resultado esportivo homologado e não pode ser combinado
                automaticamente. Dados esportivos homologados (TL, Qualifying, Sprint, GP e
                pontuação FIA) não podem ser arbitrariamente mesclados.
              </p>
              {conflict.localBlockingReasons.length > 0 && (
                <div className="pt-1 text-[11px] text-destructive font-mono space-y-1">
                  <strong>Motivo do bloqueio esportivo:</strong>
                  <ul className="list-disc list-inside">
                    {conflict.localBlockingReasons.map((reason, idx) => (
                      <li key={idx}>{reason}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="p-4 rounded-xl border border-cyan-500/30 bg-cyan-950/20 text-cyan-200 text-xs space-y-1">
              <div className="flex items-center gap-2 font-bold text-sm text-cyan-300">
                <ShieldCheck className="w-4 h-4 text-cyan-400" />
                Conflito de Metadados Não Esportivos
              </div>
              <p className="text-[11px] text-muted-foreground">
                A divergência envolve apenas dados auxiliares e configurações. É possível manter o
                servidor, aplicar a versão local ou selecionar campo a campo.
              </p>
            </div>
          )}

          {/* Resumo da Diferença */}
          <div className="p-3.5 rounded-xl bg-black/40 border border-border/40 space-y-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
              Diferença Detectada
            </span>
            <p className="text-xs font-mono text-foreground">{conflict.summary}</p>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {conflict.detailedReason}
            </p>
          </div>

          {/* Escolha do Caminho de Resolução */}
          <div className="space-y-3">
            <span className="text-xs font-mono font-bold text-foreground block">
              Escolha uma forma de resolução autorizada:
            </span>

            <RadioGroup
              value={resolutionType}
              onValueChange={(val) =>
                setResolutionType(val as 'USE_SERVER' | 'USE_LOCAL' | 'MERGE_NON_SPORTING')
              }
              className="space-y-2.5"
            >
              {/* Opção 1: Usar Servidor (Sempre Permitida) */}
              <div
                className={`p-3.5 rounded-xl border transition-all cursor-pointer ${
                  resolutionType === 'USE_SERVER'
                    ? 'border-primary bg-primary/10'
                    : 'border-border/40 bg-card/40 hover:bg-card/70'
                }`}
                onClick={() => setResolutionType('USE_SERVER')}
              >
                <div className="flex items-start gap-3">
                  <RadioGroupItem value="USE_SERVER" id="opt_server" className="mt-1" />
                  <div className="space-y-1 flex-1">
                    <Label
                      htmlFor="opt_server"
                      className="font-bold text-xs flex items-center gap-2 cursor-pointer"
                    >
                      <Server className="w-3.5 h-3.5 text-primary" />
                      Usar versão do servidor (Recomendado)
                      <Badge variant="outline" className="text-[9px] font-mono border-primary/40">
                        Canônico
                      </Badge>
                    </Label>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      Seu progresso local conflitante será preservado em histórico, mas não será
                      aplicado. A base local é atualizada com os dados confirmados do servidor.
                    </p>
                  </div>
                </div>
              </div>

              {/* Opção 2: Usar Local (Apenas quando canUseLocal === true) */}
              <div
                className={`p-3.5 rounded-xl border transition-all ${
                  !conflict.canUseLocal
                    ? 'opacity-50 cursor-not-allowed border-border/20 bg-muted/10'
                    : resolutionType === 'USE_LOCAL'
                      ? 'border-amber-500 bg-amber-500/10 cursor-pointer'
                      : 'border-border/40 bg-card/40 hover:bg-card/70 cursor-pointer'
                }`}
                onClick={() => {
                  if (conflict.canUseLocal) setResolutionType('USE_LOCAL')
                }}
              >
                <div className="flex items-start gap-3">
                  <RadioGroupItem
                    value="USE_LOCAL"
                    id="opt_local"
                    disabled={!conflict.canUseLocal}
                    className="mt-1"
                  />
                  <div className="space-y-1 flex-1">
                    <Label
                      htmlFor="opt_local"
                      className="font-bold text-xs flex items-center gap-2 cursor-pointer"
                    >
                      <Smartphone className="w-3.5 h-3.5 text-amber-400" />
                      Usar progresso local
                      {!conflict.canUseLocal && (
                        <Badge
                          variant="destructive"
                          className="text-[9px] font-mono flex items-center gap-1"
                        >
                          <Lock className="w-2.5 h-2.5" /> Bloqueado por Autoridade
                        </Badge>
                      )}
                    </Label>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      {conflict.canUseLocal
                        ? 'Aplica o comando local sobre o servidor. Use com cuidado caso outros jogadores dependam desta carreira.'
                        : 'Bloqueado: o servidor possui progresso esportivo homologado incompatível.'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Opção 3: Merge Assistido de Campos Não Esportivos */}
              {conflict.canMerge && conflict.fieldDiffs && (
                <div
                  className={`p-3.5 rounded-xl border transition-all cursor-pointer ${
                    resolutionType === 'MERGE_NON_SPORTING'
                      ? 'border-cyan-500 bg-cyan-500/10'
                      : 'border-border/40 bg-card/40 hover:bg-card/70'
                  }`}
                  onClick={() => setResolutionType('MERGE_NON_SPORTING')}
                >
                  <div className="flex items-start gap-3">
                    <RadioGroupItem value="MERGE_NON_SPORTING" id="opt_merge" className="mt-1" />
                    <div className="space-y-1 flex-1">
                      <Label
                        htmlFor="opt_merge"
                        className="font-bold text-xs flex items-center gap-2 cursor-pointer"
                      >
                        <GitMerge className="w-3.5 h-3.5 text-cyan-400" />
                        Mesclagem assistida campo a campo
                        <Badge
                          variant="outline"
                          className="text-[9px] font-mono border-cyan-500/40 text-cyan-400"
                        >
                          Não Esportivo
                        </Badge>
                      </Label>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        Escolha individualmente quais campos de metadados manter. Gera um novo
                        comando canônico de resolução.
                      </p>
                    </div>
                  </div>

                  {/* Tabela de Campos Mergeáveis */}
                  {resolutionType === 'MERGE_NON_SPORTING' && (
                    <div className="mt-3 pt-3 border-t border-border/40 space-y-2">
                      <div className="grid grid-cols-4 gap-2 text-[10px] font-mono uppercase text-muted-foreground pb-1">
                        <span>Campo</span>
                        <span>Local</span>
                        <span>Servidor</span>
                        <span className="text-right">Escolha</span>
                      </div>
                      {conflict.fieldDiffs.map((field) => (
                        <div
                          key={field.fieldName}
                          className="grid grid-cols-4 gap-2 items-center text-xs font-mono p-2 rounded bg-black/40 border border-border/30"
                        >
                          <span className="font-bold truncate text-foreground">
                            {field.fieldName}
                          </span>
                          <span
                            className="truncate text-amber-300"
                            title={String(field.localValue)}
                          >
                            {String(field.localValue) || '—'}
                          </span>
                          <span
                            className="truncate text-cyan-300"
                            title={String(field.serverValue)}
                          >
                            {String(field.serverValue) || '—'}
                          </span>
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant={
                                selectedFields[field.fieldName] === 'LOCAL' ? 'default' : 'outline'
                              }
                              onClick={(e) => {
                                e.stopPropagation()
                                handleFieldChoiceChange(field.fieldName, 'LOCAL')
                              }}
                              className="h-6 px-2 text-[10px]"
                            >
                              Local
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant={
                                selectedFields[field.fieldName] === 'SERVER' ? 'default' : 'outline'
                              }
                              onClick={(e) => {
                                e.stopPropagation()
                                handleFieldChoiceChange(field.fieldName, 'SERVER')
                              }}
                              className="h-6 px-2 text-[10px]"
                            >
                              Servidor
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </RadioGroup>
          </div>
        </div>

        {/* Rodapé com Ações */}
        <div className="flex items-center justify-end gap-2 pt-4 border-t border-border/40 mt-6">
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={isResolving}
            className="text-xs font-mono"
          >
            Cancelar
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={handleConfirm}
            disabled={isResolving}
            className="text-xs font-mono gap-1.5 bg-primary text-primary-foreground"
          >
            {isResolving ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                Resolvendo conflito...
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5" />
                Confirmar Resolução
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
