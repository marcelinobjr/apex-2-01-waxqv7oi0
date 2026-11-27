import React, { useState } from 'react'
import { cn } from '@/lib/utils'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import {
  ShieldAlert,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Building2,
  Trophy,
} from 'lucide-react'
import type { EligibleTeamDTO, CandidateTeamDTO } from '@/services/seasonTeamReplacementService'

export interface SeasonTeamReplacementModalProps {
  isOpen: boolean
  onClose: () => void
  seasonYear: number
  targetSeasonYear: number
  eligibleTeam: EligibleTeamDTO
  candidates: CandidateTeamDTO[]
  onConfirmKeep: () => Promise<void>
  onConfirmReplace: (incomingTeamId: string) => Promise<void>
}

export const SeasonTeamReplacementModal: React.FC<SeasonTeamReplacementModalProps> = ({
  isOpen,
  seasonYear,
  targetSeasonYear,
  eligibleTeam,
  candidates,
  onConfirmKeep,
  onConfirmReplace,
}) => {
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null)
  const [step, setStep] = useState<'CHOICE' | 'SELECT_CANDIDATE' | 'CONFIRMATION'>('CHOICE')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const isPlayerTeam = eligibleTeam.isPlayerTeam
  const selectedCandidate = candidates.find((c) => c.id === selectedCandidateId) || null

  const handleChooseKeep = async () => {
    try {
      setIsSubmitting(true)
      await onConfirmKeep()
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleProceedToReplace = () => {
    if (candidates.length === 0) {
      setStep('CONFIRMATION')
      return
    }
    setStep('SELECT_CANDIDATE')
  }

  const handleSelectCandidate = (candidateId: string) => {
    setSelectedCandidateId(candidateId)
    setStep('CONFIRMATION')
  }

  const handleConfirmReplacement = async () => {
    if (!selectedCandidateId) {
      // Se não há candidata válida, confirmação visual de KEEP_TEAM
      try {
        setIsSubmitting(true)
        await onConfirmKeep()
      } finally {
        setIsSubmitting(false)
      }
      return
    }

    try {
      setIsSubmitting(true)
      await onConfirmReplace(selectedCandidateId)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleBack = () => {
    if (step === 'CONFIRMATION') {
      if (candidates.length > 0) {
        setStep('SELECT_CANDIDATE')
      } else {
        setStep('CHOICE')
      }
    } else if (step === 'SELECT_CANDIDATE') {
      setStep('CHOICE')
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !isSubmitting && undefined}>
      {/* Mobile: bottom-sheet quase tela cheia, corpo 100% rolável pelo toque e footer fixo.
          Desktop (sm+): comportamento original do Dialog (centralizado). */}
      <DialogContent
        className={cn(
          'flex flex-col overflow-hidden rounded-t-2xl p-0',
          // Mobile: folha ancorada no rodapé, ~92% da altura visível (dvh)
          'inset-x-0 bottom-0 top-auto translate-x-0 translate-y-0 w-full max-w-2xl h-[92dvh] max-h-[92dvh]',
          'bg-zinc-950 border-zinc-800 text-zinc-100 shadow-2xl',
          // Desktop: restaura o posicionamento original do Dialog
          'sm:left-[50%] sm:right-auto sm:top-[50%] sm:bottom-auto sm:translate-x-[-50%] sm:translate-y-[-50%]',
          'sm:h-auto sm:max-h-[85vh] sm:grid sm:rounded-lg',
        )}
      >
        <div className="shrink-0 bg-gradient-to-r from-amber-500/10 via-primary/5 to-transparent p-6 border-b border-zinc-800">
          <DialogHeader>
            <div className="flex items-center gap-2 mb-1">
              <Badge
                variant="outline"
                className="border-amber-500/40 text-amber-400 bg-amber-500/10 text-xs font-mono"
              >
                Regulamento FIA · Artigo 14.2
              </Badge>
              <Badge variant="outline" className="border-zinc-700 text-zinc-400 text-xs font-mono">
                Temporada {targetSeasonYear}
              </Badge>
            </div>
            <DialogTitle className="text-2xl font-black tracking-tight text-white flex items-center gap-2">
              <RefreshCw className="w-6 h-6 text-amber-400" /> Mudança na Grade — Temporada{' '}
              {targetSeasonYear}
            </DialogTitle>
            <DialogDescription className="text-zinc-400 text-sm">
              Avaliação de permanência da última colocada do Mundial de Construtores de {seasonYear}
              . Nenhuma equipe é rebaixada ou substituída automaticamente.
            </DialogDescription>
          </DialogHeader>
        </div>

        {/* Corpo rolável pelo toque (mobile e desktop) */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-6 space-y-6 sm:px-6 sm:max-h-[70vh]">
          {/* Card da Equipe Atual Elegível */}
          <Card className="p-4 bg-zinc-900/80 border-zinc-800">
            <span className="text-[11px] font-mono text-zinc-400 uppercase tracking-wider block mb-2 font-semibold">
              Equipe Avaliada ({eligibleTeam.finalPosition}ª no Campeonato de Construtores{' '}
              {seasonYear})
            </span>
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                {eligibleTeam.logoUrl ? (
                  <img
                    src={eligibleTeam.logoUrl}
                    alt={eligibleTeam.teamName}
                    className="w-12 h-12 rounded-xl object-contain bg-zinc-950 border border-zinc-800 p-1"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-center font-black text-amber-400">
                    {eligibleTeam.teamCode}
                  </div>
                )}
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-lg font-bold text-white leading-tight">
                      {eligibleTeam.teamName}
                    </h4>
                    {isPlayerTeam && (
                      <Badge className="bg-primary/20 text-primary border border-primary/40 text-[10px] font-mono">
                        Sua Equipe
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs font-mono text-zinc-400">
                    Código: <span className="text-zinc-200 font-bold">{eligibleTeam.teamCode}</span>{' '}
                    · Posição:{' '}
                    <span className="text-zinc-200 font-bold">{eligibleTeam.finalPosition}º</span> ·
                    Pontos: <span className="text-zinc-200 font-bold">{eligibleTeam.points}</span>
                  </p>
                </div>
              </div>

              <div className="text-right">
                <span className="text-xs font-mono text-amber-400 block font-semibold">
                  ELIGIBLE_FOR_REPLACEMENT
                </span>
                <span className="text-[11px] text-zinc-500">Decisão do Jogador</span>
              </div>
            </div>
          </Card>

          {/* STEP 1: Escolha Principal */}
          {step === 'CHOICE' && (
            <div className="space-y-4">
              {isPlayerTeam ? (
                <div className="rounded-xl border border-primary/30 bg-primary/10 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-primary font-bold text-sm">
                    <ShieldAlert className="w-4 h-4" /> Proteção de Controle Humano Ativa
                  </div>
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    A equipe avaliada é controlada diretamente por você. Pelas regras de integridade
                    desta versão, a equipe do jogador não pode ser substituída ou dispensada da
                    grade. Sua permanência para a temporada {targetSeasonYear} está garantida.
                  </p>
                </div>
              ) : (
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Como comissário e gestor da categoria, você pode optar por manter a equipe{' '}
                  <strong className="text-zinc-200">{eligibleTeam.teamName}</strong> no grid para{' '}
                  {targetSeasonYear} ou autorizar a entrada de uma nova construtora candidata do
                  catálogo internacional.
                </p>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                <Button
                  onClick={handleChooseKeep}
                  disabled={isSubmitting}
                  className="h-auto p-4 flex flex-col items-start gap-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-left"
                >
                  <div className="flex items-center gap-2 text-white font-bold text-sm">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Manter equipe na grade
                  </div>
                  <span className="text-xs text-zinc-400 font-normal">
                    {eligibleTeam.teamName} continua disputando a Fórmula 1 em {targetSeasonYear}.
                  </span>
                </Button>

                {!isPlayerTeam && (
                  <Button
                    onClick={handleProceedToReplace}
                    disabled={isSubmitting}
                    variant="outline"
                    className="h-auto p-4 flex flex-col items-start gap-1 border-amber-500/40 hover:bg-amber-500/10 hover:border-amber-500 text-left"
                  >
                    <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
                      <RefreshCw className="w-4 h-4 text-amber-400" /> Substituir equipe
                    </div>
                    <span className="text-xs text-zinc-400 font-normal">
                      Abrir vaga para uma nova construtora estrear em {targetSeasonYear}.
                    </span>
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* STEP 2: Seleção de Candidata */}
          {step === 'SELECT_CANDIDATE' && (
            <div className="space-y-4">
              <div>
                <h4 className="text-sm font-bold text-white flex items-center gap-2 mb-1">
                  <Building2 className="w-4 h-4 text-primary" /> Construtoras Candidatas Disponíveis
                </h4>
                <p className="text-xs text-zinc-400">
                  Selecione qual marca internacional substituirá {eligibleTeam.teamName} na
                  temporada {targetSeasonYear}. O histórico da antiga é integralmente preservado nos
                  arquivos.
                </p>
              </div>

              {candidates.length === 0 ? (
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-6 text-center space-y-3">
                  <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
                  <p className="text-sm text-zinc-300 font-semibold">
                    Nenhuma equipe disponível para entrada nesta temporada.
                  </p>
                  <p className="text-xs text-zinc-500">
                    Todas as equipes homologadas no catálogo já estão ativas na grade atual.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[300px] overflow-y-auto pr-1">
                  {candidates.map((cand) => (
                    <button
                      key={cand.id}
                      onClick={() => handleSelectCandidate(cand.id)}
                      className="p-3 rounded-xl border border-zinc-800 hover:border-primary/60 bg-zinc-900/60 hover:bg-zinc-900 transition-all text-left flex items-center gap-3 group"
                    >
                      {cand.logoUrl ? (
                        <img
                          src={cand.logoUrl}
                          alt={cand.name}
                          className="w-10 h-10 rounded-lg object-contain bg-zinc-950 border border-zinc-800 p-1 group-hover:border-primary/40"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-zinc-950 border border-zinc-800 flex items-center justify-center font-bold text-xs text-zinc-400">
                          {cand.code}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-white truncate group-hover:text-primary transition-colors">
                            {cand.name}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-500">({cand.code})</span>
                        </div>
                        <p className="text-xs text-zinc-400 truncate">
                          {cand.country} ({cand.countryCode})
                        </p>
                      </div>
                      <ArrowRight className="w-4 h-4 text-zinc-600 group-hover:text-primary transition-colors" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* STEP 3: Confirmação Explícita */}
          {step === 'CONFIRMATION' && (
            <div className="space-y-4">
              {selectedCandidate ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-2">
                    <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
                      <AlertTriangle className="w-4 h-4" /> Confirmação da Substituição de Equipe
                    </div>
                    <p className="text-sm font-semibold text-white">
                      Substituir {eligibleTeam.teamName} por {selectedCandidate.name} na temporada{' '}
                      {targetSeasonYear}?
                    </p>
                    <ul className="text-xs text-zinc-300 space-y-1 list-disc list-inside pt-1">
                      <li>
                        O histórico esportivo e financeiro da {eligibleTeam.teamName} é
                        integralmente preservado.
                      </li>
                      <li>
                        A {selectedCandidate.name} entra oficialmente na temporada{' '}
                        {targetSeasonYear}.
                      </li>
                      <li>
                        Esta decisão é irrevogável e não pode ser aplicada duas vezes no mesmo
                        campeonato.
                      </li>
                    </ul>
                  </div>

                  {/* Comparativo Visual */}
                  <div className="flex items-center justify-between gap-3 p-3 bg-zinc-900 rounded-xl border border-zinc-800">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-lg bg-zinc-950 border border-zinc-800 flex items-center justify-center text-xs font-bold text-zinc-400">
                        {eligibleTeam.teamCode}
                      </div>
                      <div>
                        <span className="text-xs text-zinc-500 block">Deixa o grid</span>
                        <span className="text-xs font-bold text-zinc-200">
                          {eligibleTeam.teamName}
                        </span>
                      </div>
                    </div>

                    <ArrowRight className="w-4 h-4 text-amber-400" />

                    <div className="flex items-center gap-2">
                      {selectedCandidate.logoUrl ? (
                        <img
                          src={selectedCandidate.logoUrl}
                          alt={selectedCandidate.name}
                          className="w-8 h-8 rounded-lg object-contain bg-zinc-950 border border-zinc-800 p-0.5"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-lg bg-zinc-950 border border-zinc-800 flex items-center justify-center text-xs font-bold text-primary">
                          {selectedCandidate.code}
                        </div>
                      )}
                      <div>
                        <span className="text-xs text-zinc-500 block">Entra no grid</span>
                        <span className="text-xs font-bold text-emerald-400">
                          {selectedCandidate.name}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-2 text-center">
                  <p className="text-sm font-semibold text-white">
                    Confirmar permanência da equipe {eligibleTeam.teamName} na temporada{' '}
                    {targetSeasonYear}?
                  </p>
                  <p className="text-xs text-zinc-400">
                    Nenhuma equipe candidata está disponível para substituição nesta rodada.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="shrink-0 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] bg-zinc-950 border-t border-zinc-800 flex items-center justify-between sm:justify-between">
          <div>
            {step !== 'CHOICE' && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleBack}
                disabled={isSubmitting}
                className="text-xs text-zinc-400 hover:text-white"
              >
                Voltar
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step === 'CONFIRMATION' && (
              <Button
                onClick={handleConfirmReplacement}
                disabled={isSubmitting}
                className="bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs"
              >
                {isSubmitting ? (
                  <span className="flex items-center gap-1.5">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Registrando...
                  </span>
                ) : selectedCandidate ? (
                  `Confirmar Substituição de Equipe`
                ) : (
                  `Confirmar e Manter Equipe`
                )}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
