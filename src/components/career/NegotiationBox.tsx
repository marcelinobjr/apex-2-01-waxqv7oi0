// src/components/career/NegotiationBox.tsx
// NEGOTIATION-INLINE-01 (28/11/2026) — GRUPO D (29/11/2026)
//
// A negociação vivia num <Dialog> (modal por cima da tela). O modal tem dois
// defeitos que o dono viu na prática:
//   1. Ao aparecer a contraproposta o conteúdo cresce, o modal é posicionado por
//      `top-[50%] translate-y-[-50%]` e o topo sai do viewport: o que fica na
//      tela é o fundo escuro do overlay — "ficou preta".
//   2. O corpo do diálogo é condicional a `selectedDriver`; se ele for a null com
//      o diálogo aberto, não sobra nada dentro e a tela fica vazia.
//
// A REGRA: a negociação é um BLOCO DE PÁGINA, no mesmo box, aberto logo abaixo
// do piloto clicado. Nada de modal, nada de recarregar a tela. Toda a conversa
// (proposta, contraproposta, rodadas) aparece no mesmo lugar, sempre visível, e
// o histórico de rodadas é renderizado — antes ele era guardado e nunca mostrado.
//
// O sério fica no serviço (driverMarketService.submitProposal/signContract); aqui
// é só apresentação e estado de formulário.
//
// GRUPO D (29/11/2026): incorporado do APEX 2.0 sem alteração de lógica.

import React from 'react'
import { AlertTriangle, Briefcase, CheckCircle2, ChevronDown, MessageSquare, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import type { ContractRole, NegotiationStatus } from '@/services/driverMarketService'

export interface NegotiationRoundView {
  round: number
  offeredSalary: number
  offeredBonus: number
  targetDurationYears: number
  targetRole?: ContractRole
  counterSalary?: number
  counterBonus?: number
  counterDurationYears?: number
  counterRole?: ContractRole
  status?: string
  message?: string
}

export interface NegotiationResultView {
  status: NegotiationStatus
  responseMessage: string
  counterSalary?: number
  counterBonus?: number
  counterDurationYears?: number
  counterRole?: ContractRole
  roundNumber?: number
}

const ROTULO_VAGA: Record<string, string> = {
  PRIMARY_1: 'Titular · Carro 1',
  PRIMARY_2: 'Titular · Carro 2',
  RESERVE: 'Reserva',
}

const money = (v?: number) =>
  typeof v === 'number' && Number.isFinite(v) ? `$${(v / 1_000_000).toFixed(2)}M` : '—'

export interface NegotiationBoxProps {
  driverName: string
  nationality?: string
  overall?: number
  currentTeamName?: string
  expectedSalary: number
  careerCurrentYear: number

  targetSlot: ContractRole
  startSeason: number
  durationYears: number
  offeredSalary: number
  offeredBonus: number
  onTargetSlotChange: (v: ContractRole) => void
  onStartSeasonChange: (v: number) => void
  onDurationYearsChange: (v: number) => void
  onOfferedSalaryChange: (v: number) => void
  onOfferedBonusChange: (v: number) => void

  round: number
  history: NegotiationRoundView[]
  result: NegotiationResultView | null

  busy: boolean
  onSubmit: () => void
  onAcceptCounter: () => void
  onSign: () => void
  onClose: () => void
}

export function NegotiationBox(props: NegotiationBoxProps) {
  const {
    driverName,
    nationality,
    overall,
    currentTeamName,
    expectedSalary,
    careerCurrentYear,
    targetSlot,
    startSeason,
    durationYears,
    offeredSalary,
    offeredBonus,
    onTargetSlotChange,
    onStartSeasonChange,
    onDurationYearsChange,
    onOfferedSalaryChange,
    onOfferedBonusChange,
    round,
    history,
    result,
    busy,
    onSubmit,
    onAcceptCounter,
    onSign,
    onClose,
  } = props

  const teveContraproposta = result?.status === 'COUNTER_OFFER'
  const aceito = result?.status === 'ACCEPTED'
  const fechado = result?.status === 'REJECTED'

  // Diferença entre a oferta atual e a última contraproposta — o número que o
  // dono realmente precisa ver para decidir se sobe ou não.
  const ultimaContra = teveContraproposta ? Number(result?.counterSalary) || 0 : 0
  const diferenca = ultimaContra > 0 ? ultimaContra - offeredSalary : 0

  return (
    <div className="rounded-2xl border-2 border-primary/40 bg-card/70 p-4 sm:p-5 space-y-4 shadow-lg">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Briefcase className="w-4 h-4 text-primary shrink-0" />
            <h3 className="font-bold text-base truncate">Negociação com {driverName}</h3>
            <Badge variant="outline" className="text-[10px] font-mono shrink-0">
              Rodada {Math.min(round, 4)} / 4
            </Badge>
          </div>
          <p className="text-[11px] font-mono text-muted-foreground mt-1">
            {nationality || '—'} · OV {overall ?? '—'} ·{' '}
            {currentTeamName ? currentTeamName : 'Agente livre'} · Expectativa{' '}
            {money(expectedSalary)}/ano
          </p>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} title="Fechar negociação">
          <X className="w-4 h-4" />
        </Button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
        <label className="space-y-1">
          <span className="text-muted-foreground block">Vaga</span>
          <select
            value={targetSlot}
            onChange={(e) => onTargetSlotChange(e.target.value as ContractRole)}
            className="w-full bg-black/50 border border-border/70 rounded-lg p-2 text-white"
          >
            <option value="PRIMARY_1">Titular C1</option>
            <option value="PRIMARY_2">Titular C2</option>
            <option value="RESERVE">Reserva</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-muted-foreground block">Início</span>
          <select
            value={startSeason}
            onChange={(e) => onStartSeasonChange(Number(e.target.value))}
            className="w-full bg-black/50 border border-border/70 rounded-lg p-2 text-white"
          >
            <option value={careerCurrentYear}>{careerCurrentYear}</option>
            <option value={careerCurrentYear + 1}>{careerCurrentYear + 1}</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-muted-foreground block">Anos</span>
          <select
            value={durationYears}
            onChange={(e) => onDurationYearsChange(Number(e.target.value))}
            className="w-full bg-black/50 border border-border/70 rounded-lg p-2 text-white"
          >
            <option value={1}>1</option>
            <option value={2}>2</option>
            <option value={3}>3</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-muted-foreground block">Salário/ano ($)</span>
          <input
            type="number"
            step="500000"
            value={offeredSalary}
            onChange={(e) => onOfferedSalaryChange(Number(e.target.value))}
            className="w-full bg-black/50 border border-border/70 rounded-lg p-2 text-white"
          />
        </label>

        <label className="space-y-1 col-span-2 sm:col-span-4">
          <span className="text-muted-foreground block">Bônus de assinatura ($, sai do caixa)</span>
          <input
            type="number"
            step="250000"
            value={offeredBonus}
            onChange={(e) => onOfferedBonusChange(Number(e.target.value))}
            className="w-full bg-black/50 border border-border/70 rounded-lg p-2 text-white"
          />
        </label>
      </div>

      {result && (
        <div
          className={`rounded-xl border p-3 space-y-2 text-[11px] font-mono ${
            aceito
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
              : teveContraproposta
                ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
                : 'bg-destructive/10 border-destructive/40 text-destructive'
          }`}
        >
          <div className="flex items-center gap-2 font-bold">
            {aceito ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : teveContraproposta ? (
              <MessageSquare className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>
              {aceito
                ? 'Proposta aceita'
                : teveContraproposta
                  ? 'Contraproposta do piloto'
                  : 'Negociação encerrada'}
            </span>
          </div>

          {result.responseMessage && (
            <p className="leading-relaxed whitespace-pre-wrap text-foreground/90">
              {result.responseMessage}
            </p>
          )}

          {teveContraproposta && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-amber-500/30">
              <div>
                <span className="text-muted-foreground block text-[10px]">Salário pedido</span>
                <span className="text-amber-200 font-bold">{money(result.counterSalary)}/ano</span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[10px]">Bônus pedido</span>
                <span className="text-amber-200 font-bold">{money(result.counterBonus)}</span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[10px]">
                  Diferença para sua oferta
                </span>
                <span
                  className={`font-bold ${diferenca > 0 ? 'text-amber-200' : 'text-emerald-300'}`}
                >
                  {diferenca === 0 ? 'igual' : `${diferenca > 0 ? '+' : ''}${money(diferenca)}`}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {history.length > 0 && (
        <details className="rounded-xl border border-border/40 bg-black/30 px-3 py-2">
          <summary className="cursor-pointer text-[11px] font-mono text-muted-foreground flex items-center gap-1">
            <ChevronDown className="w-3 h-3" /> {history.length} rodada(s) nesta conversa
          </summary>
          <div className="mt-2 space-y-1.5">
            {history.map((h, i) => (
              <div
                key={`${h.round}-${i}`}
                className="text-[10px] font-mono flex flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground"
              >
                <span className="text-white font-bold">R{h.round}</span>
                <span>oferta {money(h.offeredSalary)}</span>
                {typeof h.counterSalary === 'number' && h.counterSalary > 0 && (
                  <span className="text-amber-300">→ pediu {money(h.counterSalary)}</span>
                )}
                <span className="uppercase">{h.status || ''}</span>
              </div>
            ))}
          </div>
        </details>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {teveContraproposta && (
          <>
            <Button size="sm" variant="secondary" disabled={busy} onClick={onAcceptCounter}>
              Acolher condições
            </Button>
            <Button
              size="sm"
              disabled={busy}
              onClick={onSubmit}
              className="bg-amber-600 hover:bg-amber-500 text-white"
            >
              {busy ? 'Enviando...' : `Nova oferta (R${Math.min(round, 4)})`}
            </Button>
            <Button
              size="sm"
              disabled={busy}
              onClick={onSign}
              className="bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Fechar contrato
            </Button>
          </>
        )}

        {aceito && (
          <Button
            size="sm"
            disabled={busy}
            onClick={onSign}
            className="bg-emerald-600 hover:bg-emerald-500 text-white"
          >
            <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
            {busy ? 'Assinando...' : 'Formalizar e assinar'}
          </Button>
        )}

        {!result && (
          <Button size="sm" disabled={busy} onClick={onSubmit}>
            {busy ? 'Enviando...' : 'Enviar proposta'}
          </Button>
        )}

        {fechado && (
          <Button size="sm" variant="outline" disabled={busy} onClick={onSubmit}>
            Tentar nova proposta
          </Button>
        )}

        <Button size="sm" variant="ghost" disabled={busy} onClick={onClose} className="ml-auto">
          {fechado ? 'Sair' : 'Desistir'}
        </Button>
      </div>

      <p className="text-[10px] font-mono text-muted-foreground/70">
        Vaga ofertada: {ROTULO_VAGA[targetSlot] || targetSlot} · início {startSeason} ·{' '}
        {durationYears} ano(s)
      </p>
    </div>
  )
}

export default NegotiationBox
