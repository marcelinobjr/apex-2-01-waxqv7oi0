/**
 * APEX GP MANAGER 2.0 — ACADEMY-CONTRACT-01
 * AcademyContractModal.tsx
 *
 * Diálogo de Contratação de Pilotos para a Academia (inclusive menores de 18 anos).
 *
 * REGRAS MANDATÓRIAS (item 3 da especificação):
 * - Nome do piloto, foto/avatar sem distorção, idade, nacionalidade, status atual no mercado.
 * - Nível geral visível permitido pelo sistema (Overall). NUNCA revelar potencial oculto.
 * - Situação de TL1 (ex.: "TL1: não autorizado — idade inferior a 17 anos" / "TL1: elegível por idade, faltam X km" / "TL1: autorizado").
 * - Situação de Superlicença.
 * - Vagas disponíveis na Academia / capacidade total.
 * - Custo de entrada (se configurado ou US$ 0) e bolsa/salário da Academia.
 * - Duração do vínculo (anos/temporadas).
 * - Botões Cancelar / Confirmar Contratação com feedback imediato e tratamento de erros.
 */

import { useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Sparkles, ShieldAlert, CheckCircle2, UserPlus, Info } from 'lucide-react'
import { findCanonicalDriver, type Driver } from '@/data/game'
import { assetsResolver } from '@/services/assetsResolver'
import { DRIVER_PORTRAIT_PLACEHOLDER } from '@/data/driverResolver'
import {
  academyContractService,
  checkAcademyEligibility,
  type AcademyEligibilityResult,
} from '@/services/academyContractService'
import {
  calculateAcademyContractCost,
  classifyAcademyProspectTier,
} from '@/config/academyContractEconomyConfig'
import { resolveOperatingCostTier } from '@/config/operatingCostsConfig'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import { toast } from 'sonner'

export interface AcademyContractModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  driverId: string
  career: CareerRecord | null
  careerState: CareerStateRecord | null
  teamId?: string
  onContractSigned?: (updatedState: CareerStateRecord) => void
}

export function AcademyContractModal({
  open,
  onOpenChange,
  driverId,
  career,
  careerState,
  teamId: propTeamId,
  onContractSigned,
}: AcademyContractModalProps) {
  const [signing, setSigning] = useState(false)
  const [durationSeasons, setDurationSeasons] = useState<number>(2)

  const activeTeamId = propTeamId || career?.managed_team_id || 'team_0001'
  const canon: Driver | undefined = findCanonicalDriver(driverId) || undefined

  if (!canon || !career || !careerState) {
    return null
  }

  const portraitUrl = assetsResolver.driver(canon.id)

  // Avaliação canônica de elegibilidade
  const eligibility: AcademyEligibilityResult = checkAcademyEligibility({
    driverId: canon.id,
    teamId: activeTeamId,
    career,
    careerState,
  })

  // ACADEMY-CONTRACT-BALANCE-01: Cálculo econômico regulamentar centralizado
  const teamTier = resolveOperatingCostTier({
    teamId: activeTeamId,
    annualBudget: careerState?.cost_cap_budget,
  })
  const costBreakdown = calculateAcademyContractCost({
    overall: canon.overall,
    potentialMax: canon.atributos?.potentialMax,
    age: eligibility.age,
    durationSeasons,
    teamTier,
  })

  const initialCostUsd = costBreakdown.initialSigningFeeUsd
  const annualCostUsd = costBreakdown.annualCostUsd
  const monthlyCostUsd = costBreakdown.monthlyCostUsd

  const handleConfirm = async () => {
    if (!eligibility.eligible) {
      toast.error(eligibility.rejectionReason || 'Piloto inelegível para a Academia.')
      return
    }

    try {
      setSigning(true)
      const res = await academyContractService.signAcademyContract({
        career,
        careerState,
        driverId: canon.id,
        teamId: activeTeamId,
        startSeason: career.current_year || 2026,
        durationSeasons,
        initialCost: initialCostUsd,
        periodicCost: annualCostUsd,
        origin: 'RADAR_SIGNING',
        notes: `Contratado via Radar de Talentos da Academia (${canon.nome}, ${eligibility.age ?? 'N/D'} anos, Perfil: ${costBreakdown.prospectLabel}).`,
      })

      if (res.success) {
        toast.success(
          `Piloto ${canon.nome} contratado com sucesso para a Academia da equipe! Vínculo ativo por ${durationSeasons} temporadas.`,
        )
        onOpenChange(false)
        if (onContractSigned) {
          onContractSigned(res.updatedState)
        }
      } else {
        toast.error(res.rejectionReason || 'Não foi possível concluir a contratação.')
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      toast.error(`Erro ao assinar contrato de Academia: ${msg}`)
    } finally {
      setSigning(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl bg-neutral-950 border-neutral-800 text-neutral-100 p-5 sm:p-6 shadow-2xl">
        <DialogHeader className="space-y-1">
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-neutral-100">
            <UserPlus className="w-5 h-5 text-red-500" />
            Contratar Piloto para a Academia
          </DialogTitle>
          <DialogDescription className="text-xs text-neutral-400">
            Formação institucional e desenvolvimento técnico para jovens talentos (até 22 anos
            inclusive).
          </DialogDescription>
        </DialogHeader>

        {/* Ficha Resumida do Piloto */}
        <div className="p-3.5 rounded-xl border border-neutral-800 bg-neutral-900/60 flex items-center gap-4">
          <div className="w-16 h-20 rounded-lg overflow-hidden border border-neutral-800 bg-neutral-950 shrink-0">
            <img
              src={portraitUrl}
              alt={canon.nome}
              className="w-full h-full object-cover object-top"
              onError={(e) => {
                e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
              }}
            />
          </div>

          <div className="flex-1 min-w-0 space-y-1 text-xs">
            <div className="flex items-center justify-between gap-1">
              <h3 className="font-bold text-sm text-neutral-100 truncate">{canon.nome}</h3>
              <Badge
                variant="outline"
                className="font-mono text-xs border-red-500/40 text-red-400 shrink-0"
              >
                OVR {canon.overall}
              </Badge>
            </div>

            <div className="text-muted-foreground flex items-center gap-2 text-[11px] font-mono">
              <span>{canon.pais}</span>
              <span>·</span>
              <span>{eligibility.age !== null ? `${eligibility.age} anos` : 'Idade N/D'}</span>
              {eligibility.age !== null && eligibility.age < 18 && (
                <Badge
                  variant="outline"
                  className="text-[9px] px-1 py-0 border-purple-500/40 text-purple-300"
                >
                  Menor de 18 anos
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-2 pt-0.5">
              <Badge
                variant="outline"
                className="text-[10px] px-1.5 py-0 border-neutral-700 text-neutral-300"
              >
                Vínculo: Formação de Base
              </Badge>
              <Badge
                variant="outline"
                className="text-[10px] px-1.5 py-0 border-cyan-500/30 text-cyan-300"
              >
                Vagas: {eligibility.occupiedSlots}/{eligibility.totalCapacity}
              </Badge>
            </div>
          </div>
        </div>

        {/* Situação Regulatória e Esportiva */}
        <div className="space-y-2 text-xs font-mono">
          <div className="p-3 rounded-lg border border-neutral-800/80 bg-neutral-900/40 space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <span className="text-muted-foreground">Situação de TL1:</span>
              <span
                className={`font-semibold text-right ${
                  eligibility.eligibilityEvaluation.allowedSessions.freePractice1
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }`}
              >
                {eligibility.tl1StatusText}
              </span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="text-muted-foreground">Situação de Superlicença:</span>
              <span
                className={`font-semibold text-right ${
                  eligibility.eligibilityEvaluation.currentStatus === 'SUPERLICENCE_ISSUED'
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }`}
              >
                {eligibility.superlicenceStatusText}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-neutral-400 border-t border-neutral-800 pt-1.5 mt-1">
              <span>Km Homologado FIA:</span>
              <span className="text-neutral-200 font-bold">
                {eligibility.eligibilityEvaluation.totalHomologatedKm} km
              </span>
            </div>
          </div>

          {/* Condições Econômicas e Duração */}
          <div className="p-3 rounded-lg border border-neutral-800 bg-neutral-900/40 space-y-2 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Classificação de Prospecto:</span>
              <Badge variant="outline" className="border-amber-500/40 text-amber-300 text-[10px]">
                {costBreakdown.prospectLabel}
              </Badge>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1 border-t border-neutral-800/60">
              <div>
                <span className="text-muted-foreground block text-[10px]">Taxa de Admissão:</span>
                <span className="text-neutral-200 font-bold">
                  US$ {initialCostUsd.toLocaleString('pt-BR')}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[10px]">Custo Anual:</span>
                <span className="text-emerald-400 font-bold">
                  US$ {annualCostUsd.toLocaleString('pt-BR')}
                </span>
                <span className="text-[9px] text-muted-foreground block">
                  (~US$ {monthlyCostUsd.toLocaleString('pt-BR')}/mês)
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[10px]">Duração:</span>
                <div className="flex items-center gap-1 mt-0.5">
                  {[1, 2, 3].map((years) => (
                    <button
                      key={years}
                      type="button"
                      onClick={() => setDurationSeasons(years)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition-colors ${
                        durationSeasons === years
                          ? 'border-red-500 bg-red-950/40 text-red-300'
                          : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                      }`}
                    >
                      {years}a
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="text-[10px] text-neutral-400 flex items-center justify-between border-t border-neutral-800/40 pt-1">
              <span>
                Compromisso Total ({durationSeasons} ano{durationSeasons > 1 ? 's' : ''}):
              </span>
              <span className="text-neutral-200 font-bold font-mono">
                US$ {costBreakdown.totalCommitmentUsd.toLocaleString('pt-BR')}
                {costBreakdown.durationDiscountPct > 0 && (
                  <span className="text-emerald-400 ml-1">
                    (-{costBreakdown.durationDiscountPct}%)
                  </span>
                )}
              </span>
            </div>
          </div>

          {/* Aviso Específico de Elegibilidade / Inelegibilidade */}
          {!eligibility.eligible ? (
            <div className="p-3 rounded-lg border border-red-500/40 bg-red-950/20 text-red-300 flex items-start gap-2 text-xs">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
              <div>
                <strong className="font-bold">Contratação Bloqueada:</strong>{' '}
                {eligibility.rejectionReason}
              </div>
            </div>
          ) : (
            <div className="p-2.5 rounded-lg border border-neutral-800/80 bg-neutral-900/20 text-neutral-400 text-[11px] flex items-start gap-2">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-cyan-400" />
              <span>
                A contratação vincula o piloto à Academia e habilita treinamentos e testes TPC.
                Permissões de pista oficial (TL1 e Superlicença) continuam regidas pelos critérios
                da FIA (idade mínima 17 anos e km homologados).
              </span>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0 mt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={signing}
            className="text-xs font-mono border-neutral-800 hover:bg-neutral-900"
          >
            Cancelar
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={() => void handleConfirm()}
            disabled={signing || !eligibility.eligible}
            className="bg-red-600 hover:bg-red-700 text-white font-mono text-xs font-bold gap-1.5"
          >
            {signing ? (
              'Processando...'
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                Confirmar Contratação
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
