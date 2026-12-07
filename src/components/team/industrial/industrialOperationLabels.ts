/**
 * APEX 2.01 — E4.3A-R1 — RÓTULOS E FRASES POR OPERAÇÃO INDUSTRIAL.
 *
 * Os diálogos de autorização e cancelamento foram escritos na E4.2B quando só
 * existia fabricação convencional. Com a revisão (E4.3A) entrando na mesma
 * fila e nos mesmos fluxos financeiros, eles precisam distinguir a operação —
 * sem perder os rótulos homologados da fabricação.
 *
 * REGRA DESTE ARQUIVO: é uma camada de TEXTO. Nenhuma decisão financeira, de
 * estado ou de elegibilidade vive aqui — isso continua sendo do servidor.
 * Se uma operação nova aparecer, ela cai no texto de fabricação por padrão em
 * vez de quebrar a tela.
 */

export type IndustrialOperationKind = 'FABRICATION' | 'REVISION' | 'EMERGENCY_FABRICATION'

/** Normaliza a operação vinda do registro (tolerante a variação de caixa). */
export function toOperationKind(value: unknown): IndustrialOperationKind {
  const raw = typeof value === 'string' ? value.trim().toUpperCase() : ''
  if (raw === 'REVISION') return 'REVISION'
  if (raw === 'EMERGENCY_FABRICATION') return 'EMERGENCY_FABRICATION'
  return 'FABRICATION'
}

export function isRevisionOperation(value: unknown): boolean {
  return toOperationKind(value) === 'REVISION'
}

/* ============================ AUTORIZAÇÃO ============================ */

/** Título/kicker do diálogo de autorização financeira. */
export function authorizeKicker(operation: unknown): string {
  return isRevisionOperation(operation)
    ? 'Autorização financeira da revisão'
    : 'Autorização financeira da fabricação'
}

/** Frase de impacto da autorização — exigida na E4.3A-R1 §1 para a revisão. */
export const REVISION_AUTHORIZE_PHRASE =
  'O pagamento integral da revisão será realizado e o componente ficará indisponível para instalação até a conclusão ou cancelamento elegível da manutenção.'

/** Frase homologada da fabricação (E4.2B) — PRESERVADA, não reescrita. */
export const FABRICATION_AUTHORIZE_PHRASE =
  'A autorização financeira realizará o pagamento integral da fabricação e incluirá a ordem na fila de produção industrial.'

export function authorizePhrase(operation: unknown): string {
  return isRevisionOperation(operation) ? REVISION_AUTHORIZE_PHRASE : FABRICATION_AUTHORIZE_PHRASE
}

/** Rótulo do botão enquanto a autorização está em curso. */
export function authorizeSubmittingLabel(operation: unknown): string {
  return isRevisionOperation(operation) ? 'Autorizando revisão…' : 'Autorizando fabricação…'
}

/** Rótulo do botão que abre a autorização. */
export function authorizeActionLabel(
  operation: unknown,
): 'Autorizar revisão' | 'Autorizar fabricação' {
  return isRevisionOperation(operation) ? 'Autorizar revisão' : 'Autorizar fabricação'
}

/* ============================ CANCELAMENTO ============================ */

/** Variante A: ainda não autorizada (nada pago). */
export function cancelUnpaidKicker(operation: unknown): string {
  return isRevisionOperation(operation)
    ? 'Cancelar solicitação de revisão'
    : 'Cancelar solicitação de fabricação'
}

/** Variante B: autorizada, execução não iniciada (estorno integral). */
export function cancelAuthorizedKicker(operation: unknown): string {
  return isRevisionOperation(operation) ? 'Cancelar revisão' : 'Cancelar fabricação'
}

export function cancelUnpaidSubtitle(operation: unknown): string {
  return isRevisionOperation(operation)
    ? 'A solicitação de revisão ainda não foi autorizada financeiramente.'
    : 'A solicitação ainda não foi autorizada financeiramente.'
}

export function cancelAuthorizedSubtitle(operation: unknown): string {
  return isRevisionOperation(operation)
    ? 'A revisão foi autorizada, mas a execução industrial ainda não foi iniciada.'
    : 'A fabricação foi autorizada, mas a produção ainda não foi iniciada.'
}

export function cancelSubmittingLabel(operation: unknown): string {
  return isRevisionOperation(operation) ? 'Cancelando revisão…' : 'Cancelando fabricação…'
}

/** Frase da variante B — adaptada para revisão; a da fabricação é preservada. */
export const REVISION_CANCEL_PHRASE_REFUND =
  'O cancelamento desta revisão realizará o estorno integral do valor pago, desde que a execução industrial ainda não tenha sido iniciada.'

export function cancelRefundPhrase(operation: unknown): string {
  if (isRevisionOperation(operation)) return REVISION_CANCEL_PHRASE_REFUND
  return 'O cancelamento desta fabricação realizará o estorno integral do valor pago, desde que a produção ainda não tenha sido iniciada.'
}

/* ============================== ESTADOS ============================== */

/**
 * Rótulo do estado operacional quando a ordem é uma REVISÃO. Fabricação e
 * revisão compartilham os MESMOS estados canônicos (0128); o que muda é a
 * palavra — "revisão em execução", não "fabricação em execução".
 */
export function stateLabelForOperation(state: string, operation: unknown): string {
  if (!isRevisionOperation(operation)) {
    // Fabricação: rótulos canônicos já homologados (industrialLabels).
    switch (state) {
      case 'AGUARDANDO_AUTORIZACAO':
        return 'Aguardando autorização'
      case 'NA_FILA':
        return 'Na fila'
      case 'EM_EXECUCAO':
        return 'Em execução'
      case 'CONCLUIDA':
        return 'Concluída'
      case 'CANCELADA':
        return 'Cancelada'
      default:
        return state
    }
  }
  switch (state) {
    case 'AGUARDANDO_AUTORIZACAO':
      return 'Revisão aguardando autorização'
    case 'NA_FILA':
      return 'Revisão na fila'
    case 'EM_EXECUCAO':
      return 'Revisão em execução'
    case 'CONCLUIDA':
      return 'Revisão concluída'
    case 'CANCELADA':
      return 'Revisão cancelada'
    default:
      return state
  }
}

/** Rótulo do botão de detalhes, por operação. */
export function detailsTitleForOperation(operation: unknown): string {
  return isRevisionOperation(operation) ? 'Detalhes da revisão' : 'Detalhes da fabricação'
}
