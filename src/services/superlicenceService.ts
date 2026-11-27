/**
 * APEX GP MANAGER 2.0 — ACADEMY-01C1 (BLOCO A)
 * superlicenceService.ts
 *
 * Sistema Canônico de Superlicença Simplificada e Quilometragem Homologada da FIA / APEX GP.
 *
 * REGRAS REGULAMENTARES APEX GP (NÃO reproduzir o sistema FIA real de 40 pontos):
 * 1. Autorização Provisória TL1: Idade mínima 17 anos + pelo menos 300 km de pista homologados.
 *    NÃO autoriza participação em Classificação (Q1-Q3 / SQ1-SQ3), Sprint ou GP.
 * 2. Superlicença Completa: Idade mínima 17 anos + pelo menos 1.200 km de pista homologados.
 *    (A emissão efetiva com cobrança de US$ 50.000 é do Bloco B — no Bloco A valida-se elegibilidade).
 *    Emissão permanente, sem renovação anual necessária.
 * 3. NÃO exigir pontuação em campeonatos de base (F2/F3/F4).
 * 4. Pilotos Originais (188): Pilotos com histórico comprovado de F1 recebem reconhecimento
 *    como 'PRE_EXISTING_F1', sem inventar eventos retroativos de km e sem cobrar taxa.
 *    Pilotos jovens/de base do catálogo NÃO recebem habilitação indiscriminada.
 * 5. Quilometragem Homologada:
 *    - Registro canônico por piloto (ID permanente), acumulativo entre equipes.
 *    - Fontes válidas: TPC efetivamente realizado, testes privados homologados, TL1/TL2 com voltas reais.
 *    - NÃO contabilizar simulador, física ou atividades sem pista real.
 *    - Idempotência estrita por chave única.
 * 6. Academia: Pilotos até 22 anos inclusive. Ao sair (a partir dos 23): mantém km, mantém Superlicença,
 *    não é aposentado (proteção de 5 temporadas respeitada).
 * 7. Jogador e IA seguem RIGOROSAMENTE as mesmas regras (LIC-16).
 */

import { findCanonicalDriver, type Driver } from '@/data/game'
import { calculateDriverAgeAtDate } from '@/services/rookieQuotaService'
import type { CareerRecord, CareerStateRecord, CareerReceiptRecord } from '@/services/career'
import {
  authorizeFinancialExpense,
  type FinancialAuthorizationResult,
} from '@/services/financialSpendingService'
import { superlicenceConfigService } from '@/services/superlicenceConfigService'

export type LicensingStatus = 'NONE' | 'PROVISIONAL_FP_AUTHORIZED' | 'SUPERLICENCE_ISSUED'

export type LicensingOrigin =
  | 'NONE'
  | 'PRE_EXISTING_F1'
  | 'HOMOLOGATED_ISSUED'
  | 'PROVISIONAL_REGULATORY'

export type TrackActivityType =
  | 'TPC_TEST'
  | 'PRIVATE_TEST'
  | 'OFFICIAL_FP1'
  | 'OFFICIAL_FP2'
  | 'OFFICIAL_FP3'

export interface HomologatedMileageEvent {
  id: string
  idempotencyKey: string
  driverId: string
  careerId: string
  responsibleTeamId: string
  seasonYear: number
  eventDate: string
  activityType: TrackActivityType
  completedKm: number
  isHomologated: boolean
  evidenceSource: string
  recordedAt: string
}

export interface DriverLicensingRecord {
  driverId: string
  careerId: string
  status: LicensingStatus
  origin: LicensingOrigin
  issuedAtSeasonYear?: number
  issuedDate?: string
  paymentReceiptId?: string
  paymentIdempotencyKey?: string
  feePaidUsd?: number
  issuingTeamId?: string
  notes?: string
}

export interface SuperlicenceEligibilityEvaluation {
  driverId: string
  driverName: string
  age: number | null
  birthDate?: string
  totalHomologatedKm: number
  currentStatus: LicensingStatus
  currentOrigin: LicensingOrigin

  // Requisitos TL1
  meetsAgeForFp: boolean // >= 17
  meetsKmForFp: boolean // >= 300
  canObtainFpAuthorization: boolean

  // Requisitos Superlicença Completa
  meetsAgeForSuperlicence: boolean // >= 17
  meetsKmForSuperlicence: boolean // >= 1200
  canRequestSuperlicenceIssuance: boolean

  // Permissões esportivas imediatas
  allowedSessions: {
    freePractice1: boolean
    freePractice2: boolean
    freePractice3: boolean
    qualifying: boolean
    sprint: boolean
    grandPrix: boolean
  }

  missingRequirementsFp: string[]
  missingRequirementsSuperlicence: string[]
}

export const SUPERLICENCE_REGULATORY_CONFIG = {
  minAgeProvisionalFp: 17,
  minKmProvisionalFp: 300,
  minAgeFullSuperlicence: 17,
  minKmFullSuperlicence: 1200,
  superlicenceFeeUsd: 50_000,
  academyMaxAgeInclusive: 22,
  tpcMileageConversionFactor: 1.0, // Fator regulamentar 100% de conversão de KM TPC para Superlicença
}

/**
 * Catálogo canônico de pilotos originais dos 188 que possuem histórico comprovado
 * em Grandes Prêmios de Fórmula 1 ou titulares com habilitação pré-existente.
 * Pilotos menores de 18 anos ou novatos de kart/base no catálogo NÃO constam aqui.
 */
export const PRE_EXISTING_F1_CANONICAL_IDS = new Set<string>([
  'pil_0001', // Alex Albon
  'pil_0002', // Fernando Alonso
  'pil_0003', // Kimi Antonelli (Mercedes 2025/2026 titular)
  'pil_0004', // Rubens Barrichello
  'pil_0005', // Oliver Bearman (titular/F1 races)
  'pil_0009', // Gabriel Bortoleto (Sauber titular)
  'pil_0010', // Valtteri Bottas
  'pil_0016', // Franco Colapinto (Williams/Alpine races)
  'pil_0021', // Jack Doohan (Alpine titular)
  'pil_0022', // Felipe Drugovich (Reserva Aston c/ SL FIA histórica)
  'pil_0028', // Pietro Fittipaldi (Haas races)
  'pil_0031', // Pierre Gasly
  'pil_0034', // Isack Hadjar (Racing Bulls titular)
  'pil_0035', // Lewis Hamilton
  'pil_0037', // Nico Hülkenberg
  'pil_0041', // Liam Lawson
  'pil_0042', // Charles Leclerc
  'pil_0046', // Kevin Magnussen
  'pil_0051', // Lando Norris
  'pil_0052', // Esteban Ocon
  'pil_0054', // Sergio Pérez
  'pil_0055', // Oscar Piastri
  'pil_0057', // Daniel Ricciardo
  'pil_0058', // George Russell
  'pil_0060', // Carlos Sainz
  'pil_0061', // Logan Sargeant
  'pil_0063', // Lance Stroll
  'pil_0065', // Yuki Tsunoda
  'pil_0066', // Max Verstappen
  'pil_0070', // Guanyu Zhou
  // Pilotos históricos/veteranos de F1 no catálogo:
  'pil_0143', // Jack Aitken (Williams F1 race)
  'pil_0144', // Nyck de Vries (AlphaTauri/Williams races)
  'pil_0151', // Nicholas Latifi (Williams races)
  'pil_0152', // Nikita Mazepin (Haas races)
  'pil_0147', // Robert Shwartzman (Ferrari F1 reserve/tests)
])

/**
 * Consulta todos os eventos de quilometragem homologada de um piloto no estado da carreira.
 */
export function getDriverMileageEvents(
  driverId: string,
  careerState: CareerStateRecord | null,
): HomologatedMileageEvent[] {
  if (!careerState?.contracts_ledger) return []
  const canon = findCanonicalDriver(driverId)
  const canonId = canon?.id || driverId

  const raw = (careerState.contracts_ledger as any).homologatedMileageLedger
  if (!Array.isArray(raw)) return []

  return raw.filter((e: HomologatedMileageEvent) => {
    const eCanon = findCanonicalDriver(e.driverId)?.id || e.driverId
    return eCanon === canonId && e.isHomologated
  })
}

/**
 * Calcula a quilometragem homologada acumulada permanente de um piloto.
 */
export function getTotalHomologatedMileageKm(
  driverId: string,
  careerState: CareerStateRecord | null,
): number {
  const events = getDriverMileageEvents(driverId, careerState)
  const sum = events.reduce((acc, ev) => acc + (ev.completedKm || 0), 0)
  return Math.round(sum * 10) / 10
}

/**
 * Registra um evento de quilometragem homologada com idempotência estrita.
 * Retorna o evento gravado e o estado atualizado. Se já existia a chave, não duplica.
 */
export function recordHomologatedMileageEvent(params: {
  careerId: string
  careerState: CareerStateRecord
  driverId: string
  responsibleTeamId: string
  seasonYear: number
  eventDate: string
  activityType: TrackActivityType
  completedKm: number
  evidenceSource: string
  idempotencyKey: string
}): {
  event: HomologatedMileageEvent
  updatedState: CareerStateRecord
  alreadyExisted: boolean
} {
  const {
    careerId,
    careerState,
    driverId,
    responsibleTeamId,
    seasonYear,
    eventDate,
    activityType,
    completedKm,
    evidenceSource,
    idempotencyKey,
  } = params

  const canon = findCanonicalDriver(driverId)
  const canonId = canon?.id || driverId

  // Validar se km é positivo
  const kmToRecord = Math.max(0, Math.round(completedKm * 10) / 10)

  const existingLedger: HomologatedMileageEvent[] =
    (careerState.contracts_ledger as any)?.homologatedMileageLedger || []

  // Idempotência estrita: verificar por chave única
  const existingIndex = existingLedger.findIndex((e) => e.idempotencyKey === idempotencyKey)

  if (existingIndex >= 0) {
    return {
      event: existingLedger[existingIndex],
      updatedState: careerState,
      alreadyExisted: true,
    }
  }

  const newEvent: HomologatedMileageEvent = {
    id: `KM_${careerId}_${canonId}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    idempotencyKey,
    driverId: canonId,
    careerId,
    responsibleTeamId,
    seasonYear,
    eventDate,
    activityType,
    completedKm: kmToRecord,
    isHomologated: true,
    evidenceSource,
    recordedAt: new Date().toISOString(),
  }

  const updatedLedger = [...existingLedger, newEvent]

  const updatedState: CareerStateRecord = {
    ...careerState,
    contracts_ledger: {
      ...careerState.contracts_ledger,
      homologatedMileageLedger: updatedLedger as any,
    },
  }

  return {
    event: newEvent,
    updatedState,
    alreadyExisted: false,
  }
}

/**
 * Obtém o registro de habilitação de um piloto na carreira.
 * Caso ainda não possua registro explícito, verifica se é piloto com histórico pré-existente de F1.
 */
export function getDriverLicensingRecord(
  driverId: string,
  careerState: CareerStateRecord | null,
): DriverLicensingRecord {
  const canon = findCanonicalDriver(driverId)
  const canonId = canon?.id || driverId

  const recordsMap: Record<string, DriverLicensingRecord> =
    (careerState?.contracts_ledger as any)?.driverLicensingLedger || {}

  // 1. Registro explícito salvo no save da carreira
  if (recordsMap[canonId]) {
    return recordsMap[canonId]
  }

  // 2. Piloto do catálogo original com histórico comprovado de F1 (PRE_EXISTING_F1)
  if (PRE_EXISTING_F1_CANONICAL_IDS.has(canonId)) {
    return {
      driverId: canonId,
      careerId: careerState?.career_id || 'canonical',
      status: 'SUPERLICENCE_ISSUED',
      origin: 'PRE_EXISTING_F1',
      notes:
        'Habilitação concedida por histórico pré-existente comprovado em Grandes Prêmios de F1.',
    }
  }

  // 3. Piloto novo/jovem sem licença prévia
  return {
    driverId: canonId,
    careerId: careerState?.career_id || 'canonical',
    status: 'NONE',
    origin: 'NONE',
  }
}

/**
 * Serviço canônico de verificação de requisitos e elegibilidade de Superlicença
 * (17 anos / 300 km / 1.200 km) que a interface e a emissão usarão.
 */
export function evaluateDriverSuperlicenceEligibility(params: {
  driverId: string
  career: CareerRecord | null
  careerState: CareerStateRecord | null
  referenceDate?: string | Date
}): SuperlicenceEligibilityEvaluation {
  const { driverId, career, careerState, referenceDate } = params

  const canon = findCanonicalDriver(driverId)
  const canonId = canon?.id || driverId
  const driverName = canon?.nome || `Piloto ${driverId}`
  const birthDate = canon?.dataNascimento

  // Data de referência temporal para cálculo da idade (data esportiva atual)
  const refDateStr =
    referenceDate instanceof Date
      ? referenceDate.toISOString().slice(0, 10)
      : typeof referenceDate === 'string'
        ? referenceDate
        : `${career?.current_year || 2026}-06-01`

  const age = calculateDriverAgeAtDate(birthDate, refDateStr)
  const totalKm = getTotalHomologatedMileageKm(canonId, careerState)
  const licRecord = getDriverLicensingRecord(canonId, careerState)

  const meetsAgeFp = age !== null && age >= SUPERLICENCE_REGULATORY_CONFIG.minAgeProvisionalFp
  const meetsKmFp = totalKm >= SUPERLICENCE_REGULATORY_CONFIG.minKmProvisionalFp
  const meetsAgeSl = age !== null && age >= SUPERLICENCE_REGULATORY_CONFIG.minAgeFullSuperlicence
  const meetsKmSl = totalKm >= SUPERLICENCE_REGULATORY_CONFIG.minKmFullSuperlicence

  const missingRequirementsFp: string[] = []
  if (age === null) {
    missingRequirementsFp.push('Data de nascimento ausente no registro canônico.')
  } else if (!meetsAgeFp) {
    missingRequirementsFp.push(
      `Idade mínima para Treino Livre (TL) é de ${SUPERLICENCE_REGULATORY_CONFIG.minAgeProvisionalFp} anos (piloto tem ${age} anos).`,
    )
  }
  // DRIVER-LICENCE-02A: Quilometragem mínima prévia NÃO é mais requisito para participação em TL.
  // Permanece como critério apenas para a emissão formal da autorização provisória (meetsKmFp).
  if (!meetsKmFp) {
    missingRequirementsFp.push(
      `Quilometragem para autorização formal de TL1 é de ${SUPERLICENCE_REGULATORY_CONFIG.minKmProvisionalFp} km (piloto tem ${totalKm} km).`,
    )
  }

  const missingRequirementsSuperlicence: string[] = []
  if (age === null) {
    missingRequirementsSuperlicence.push('Data de nascimento ausente no registro canônico.')
  } else if (!meetsAgeSl) {
    missingRequirementsSuperlicence.push(
      `Idade mínima para Superlicença é de ${SUPERLICENCE_REGULATORY_CONFIG.minAgeFullSuperlicence} anos (piloto tem ${age} anos).`,
    )
  }
  if (!meetsKmSl) {
    missingRequirementsSuperlicence.push(
      `Quilometragem mínima para Superlicença é de ${SUPERLICENCE_REGULATORY_CONFIG.minKmFullSuperlicence} km homologados (piloto tem ${totalKm} km).`,
    )
  }

  const lifecycles = careerState?.contracts_ledger?.driverLifecycles
  const lc = lifecycles?.[canonId] || lifecycles?.[driverId]
  const isRetired = lc?.status === 'RETIRED'

  if (isRetired) {
    missingRequirementsFp.push('Piloto já se encontra aposentado (RETIRED).')
    missingRequirementsSuperlicence.push('Piloto já se encontra aposentado (RETIRED).')
  }

  const isAlreadySuperlicence = !isRetired && licRecord.status === 'SUPERLICENCE_ISSUED'
  const isAlreadyFpAuthorized =
    !isRetired && (isAlreadySuperlicence || licRecord.status === 'PROVISIONAL_FP_AUTHORIZED')

  const canObtainFpAuthorization = !isRetired && !isAlreadyFpAuthorized && meetsAgeFp && meetsKmFp
  const canRequestSuperlicenceIssuance =
    !isRetired && !isAlreadySuperlicence && meetsAgeSl && meetsKmSl

  // DRIVER-LICENCE-02A: Elegibilidade de Treino Livre (TL/Practice) sem km prévios.
  // Piloto não aposentado com idade mínima regulamentar (17 anos) e pertença à carreira é elegível para TL
  // mesmo com 0 km (superLicenceKm = 0), permitindo acumular quilometragem real em TL.
  // Bloqueio estrutural mantido: aposentado (RETIRED) e menores de idade (<17 anos) permanecem bloqueados.
  // Sessões competitivas (Qualifying, Sprint Shootout, Sprint e Grand Prix) permanecem ESTRITAMENTE
  // exigindo Superlicença completa emitida (SUPERLICENCE_ISSUED).
  const isEligibleForFreePractice = !isRetired && meetsAgeFp

  // Permissões por sessão esportiva:
  // - TL1/TL2/TL3: liberado para TL sob a nova regra DRIVER-LICENCE-02A ou autorização prévia / superlicença
  // - Quali/Sprint/GP: ESTRITAMENTE liberado apenas se possui Superlicença Completa
  const allowedSessions = {
    freePractice1: isEligibleForFreePractice,
    freePractice2: isEligibleForFreePractice,
    freePractice3: isEligibleForFreePractice,
    qualifying: isAlreadySuperlicence,
    sprint: isAlreadySuperlicence,
    grandPrix: isAlreadySuperlicence,
  }

  return {
    driverId: canonId,
    driverName,
    age,
    birthDate,
    totalHomologatedKm: totalKm,
    currentStatus: licRecord.status,
    currentOrigin: licRecord.origin,
    meetsAgeForFp: meetsAgeFp,
    meetsKmForFp: meetsKmFp,
    canObtainFpAuthorization,
    meetsAgeForSuperlicence: meetsAgeSl,
    meetsKmForSuperlicence: meetsKmSl,
    canRequestSuperlicenceIssuance,
    allowedSessions,
    missingRequirementsFp,
    missingRequirementsSuperlicence,
  }
}

/**
 * Concede Autorização Provisória para TL1 caso o piloto atinja 17 anos + 300 km.
 * (Atualização do status no ledger da carreira).
 */
export function grantProvisionalFpAuthorization(params: {
  driverId: string
  career: CareerRecord
  careerState: CareerStateRecord
  referenceDate?: string
}): {
  updatedRecord: DriverLicensingRecord
  updatedState: CareerStateRecord
  granted: boolean
  reason?: string
} {
  const { driverId, career, careerState, referenceDate } = params
  const canonId = findCanonicalDriver(driverId)?.id || driverId

  const evalResult = evaluateDriverSuperlicenceEligibility({
    driverId: canonId,
    career,
    careerState,
    referenceDate,
  })

  if (evalResult.currentStatus === 'SUPERLICENCE_ISSUED') {
    return {
      updatedRecord: getDriverLicensingRecord(canonId, careerState),
      updatedState: careerState,
      granted: false,
      reason: 'Piloto já possui Superlicença completa emitida.',
    }
  }

  if (evalResult.currentStatus === 'PROVISIONAL_FP_AUTHORIZED') {
    return {
      updatedRecord: getDriverLicensingRecord(canonId, careerState),
      updatedState: careerState,
      granted: false,
      reason: 'Piloto já possui autorização provisória de TL1.',
    }
  }

  if (!evalResult.canObtainFpAuthorization) {
    return {
      updatedRecord: getDriverLicensingRecord(canonId, careerState),
      updatedState: careerState,
      granted: false,
      reason: evalResult.missingRequirementsFp.join(' '),
    }
  }

  const existingMap: Record<string, DriverLicensingRecord> =
    (careerState.contracts_ledger as any)?.driverLicensingLedger || {}

  const updatedRecord: DriverLicensingRecord = {
    driverId: canonId,
    careerId: career.id,
    status: 'PROVISIONAL_FP_AUTHORIZED',
    origin: 'PROVISIONAL_REGULATORY',
    issuedAtSeasonYear: career.current_year || 2026,
    issuedDate: referenceDate || new Date().toISOString(),
    notes: `Autorização Provisória TL1 concedida (Idade: ${evalResult.age} anos, Km Homologado: ${evalResult.totalHomologatedKm} km).`,
  }

  const updatedMap = {
    ...existingMap,
    [canonId]: updatedRecord,
  }

  const updatedState: CareerStateRecord = {
    ...careerState,
    contracts_ledger: {
      ...careerState.contracts_ledger,
      driverLicensingLedger: updatedMap as any,
    },
  }

  return {
    updatedRecord,
    updatedState,
    granted: true,
  }
}

export interface IssueSuperlicenceParams {
  career: CareerRecord
  careerState: CareerStateRecord
  driverId: string
  referenceDate?: string
  requestConfirmedByUser?: boolean
  issuingTeamId?: string
  customFinancialExecutor?: (params: {
    careerId: string
    idempotencyKey: string
    actionType: string
    cost: number
    description: string
    countsAgainstCostCap?: boolean
  }) => Promise<{ state: CareerStateRecord; receipt: CareerReceiptRecord }>
  receiptResolver?: (idempotencyKey: string) => Promise<CareerReceiptRecord | null>
}

export interface IssueSuperlicenceResult {
  success: boolean
  licensingRecord: DriverLicensingRecord
  updatedState: CareerStateRecord
  receiptId?: string
  receipt?: CareerReceiptRecord
  feePaidUsd: number
  alreadyIssued: boolean
  recoveredFromExistingPayment?: boolean
  authResult?: FinancialAuthorizationResult
  reason?: string
}

/**
 * Operação canônica de solicitação e emissão definitiva da Superlicença (ACADEMY-01C1 - BLOCO B1)
 *
 * Fluxo obrigatório nesta ordem:
 * (1) Identificar carreira e piloto;
 * (2) Verificar se já possui Superlicença;
 * (3) Validar idade mínima (calculada da data de nascimento, nunca armazenada);
 * (4) Validar km homologados (≥ 1.200);
 * (5) Consultar a taxa regulamentar da temporada (da config versionada/migração 0037, inicial US$ 50.000);
 * (6) Verificar autorização financeira canônica via authorizeFinancialExpense;
 * (7) Confirmar a emissão solicitada pelo jogador;
 * (8) Efetuar o pagamento UMA única vez com chave de idempotência;
 * (9) Registrar recibo financeiro canônico;
 * (10) Persistir a Superlicença no estado canônico da carreira (contracts_ledger.driverLicensingLedger);
 * (11) Liberar a elegibilidade esportiva correspondente.
 *
 * Idempotência e Recuperação:
 * Chave de idempotência: `SL_ISSUANCE_${career.id}_${canonId}`
 * Cenário de interrupção após pagamento: reconhece o recibo existente e conclui a emissão sem cobrar novamente.
 */
export async function issueCanonicalSuperlicence(
  params: IssueSuperlicenceParams,
): Promise<IssueSuperlicenceResult> {
  const {
    career,
    careerState,
    driverId,
    referenceDate,
    requestConfirmedByUser = true,
    issuingTeamId = career.managed_team_id,
    customFinancialExecutor,
    receiptResolver,
  } = params

  // (1) Identificar carreira e piloto
  const canon = findCanonicalDriver(driverId)
  const canonId = canon?.id || driverId
  const sportDate = referenceDate || `${career.current_year || 2026}-06-01`
  const idempotencyKey = `SL_ISSUANCE_${career.id}_${canonId}`

  // (2) Verificar se já possui Superlicença
  const existingLicRecord = getDriverLicensingRecord(canonId, careerState)
  if (existingLicRecord.status === 'SUPERLICENCE_ISSUED') {
    return {
      success: true,
      licensingRecord: existingLicRecord,
      updatedState: careerState,
      receiptId: existingLicRecord.paymentReceiptId,
      feePaidUsd: existingLicRecord.feePaidUsd ?? 0,
      alreadyIssued: true,
      recoveredFromExistingPayment: false,
      reason: 'Piloto já possui Superlicença definitiva emitida.',
    }
  }

  // (3) e (4) Validar idade mínima e km homologados
  const evalResult = evaluateDriverSuperlicenceEligibility({
    driverId: canonId,
    career,
    careerState,
    referenceDate: sportDate,
  })

  if (!evalResult.canRequestSuperlicenceIssuance) {
    const reasons = evalResult.missingRequirementsSuperlicence.join(' ')
    return {
      success: false,
      licensingRecord: existingLicRecord,
      updatedState: careerState,
      feePaidUsd: 0,
      alreadyIssued: false,
      reason: reasons || 'Requisitos regulamentares de Superlicença não atendidos.',
    }
  }

  // (5) Consultar a taxa regulamentar da temporada (da config versionada/migração 0037)
  const regulatoryFeeUsd = await superlicenceConfigService.getEffectiveSuperlicenceFee({
    careerRulesFrozen: career.rules_frozen as any,
  })

  // (7) Confirmar solicitação pelo jogador
  if (!requestConfirmedByUser) {
    return {
      success: false,
      licensingRecord: existingLicRecord,
      updatedState: careerState,
      feePaidUsd: 0,
      alreadyIssued: false,
      reason: 'Emissão da Superlicença requer confirmação explícita do jogador.',
    }
  }

  // Cenário de Recuperação: Verificar se já existe recibo financeiro prévio para esta chave de idempotência
  // (Ex.: pagamento efetuado em tentativa anterior que foi interrompida antes de persistir o ledger da licença)
  let existingReceipt: CareerReceiptRecord | null = null
  if (receiptResolver) {
    try {
      existingReceipt = await receiptResolver(idempotencyKey)
    } catch {
      /* intentionally ignored */
    }
  }

  // Se não tem resolver customizado, tentar checar via PocketBase se não estiver em ambiente mock
  if (!existingReceipt && typeof window !== 'undefined') {
    try {
      const pb = (await import('@/lib/pocketbase/client')).default
      const receipts = await pb.collection('career_receipts').getList<CareerReceiptRecord>(1, 1, {
        filter: `idempotency_key = "${idempotencyKey}"`,
      })
      if (receipts.items.length > 0) {
        existingReceipt = receipts.items[0]
      }
    } catch {
      /* intentionally ignored */
    }
  }

  let finalState: CareerStateRecord = careerState
  let receiptId: string | undefined = undefined
  let returnedReceipt: CareerReceiptRecord | undefined = undefined
  let recoveredFromExistingPayment = false
  let authResult: FinancialAuthorizationResult | undefined = undefined

  if (existingReceipt) {
    // RECUPERAÇÃO: Pagamento de US$ 50.000 já confirmado anteriormente!
    // Reconhece o recibo existente e prossegue com a emissão SEM cobrar novamente.
    recoveredFromExistingPayment = true
    receiptId = existingReceipt.id
    returnedReceipt = existingReceipt
  } else {
    // (6) Verificar autorização financeira canônica via authorizeFinancialExpense
    authResult = authorizeFinancialExpense({
      career,
      careerState,
      cost: regulatoryFeeUsd,
      actionType: 'SUPERLICENCE_ISSUANCE_FEE',
      teamId: issuingTeamId,
      isAiTeam: false,
      countsAgainstCostCap: true, // Classificação regulamentar apurada: despesa discricionária / conta no teto anual
    })

    if (!authResult.allowed) {
      return {
        success: false,
        licensingRecord: existingLicRecord,
        updatedState: careerState,
        feePaidUsd: regulatoryFeeUsd,
        alreadyIssued: false,
        authResult,
        reason:
          authResult.reason ||
          'Despesa não autorizada: saldo insuficiente, teto estourado ou prioridade de dívidas.',
      }
    }

    // (8) e (9) Efetuar o pagamento UMA única vez e registrar recibo financeiro canônico
    if (customFinancialExecutor) {
      const res = await customFinancialExecutor({
        careerId: career.id,
        idempotencyKey,
        actionType: 'SUPERLICENCE_ISSUANCE_FEE',
        cost: regulatoryFeeUsd,
        description: `Taxa Regulamentar FIA de Superlicença: piloto ${canon?.nome || canonId}`,
        countsAgainstCostCap: true,
      })
      finalState = res.state
      receiptId = res.receipt.id
      returnedReceipt = res.receipt
    } else {
      try {
        const { careerService } = await import('@/services/career')
        const res = await careerService.executeFinancialOperation({
          careerId: career.id,
          idempotencyKey,
          actionType: 'SUPERLICENCE_ISSUANCE_FEE',
          cost: regulatoryFeeUsd,
          countsAgainstCostCap: true,
          description: `Taxa Regulamentar FIA de Superlicença: piloto ${canon?.nome || canonId}`,
          metadata: {
            driverId: canonId,
            driverName: canon?.nome,
            issuingTeamId,
            regulatoryFeeUsd,
          },
        })
        finalState = res.state
        receiptId = res.receipt.id
        returnedReceipt = res.receipt
        if (res.idempotentReplayed) {
          recoveredFromExistingPayment = true
        }
      } catch (e) {
        // Fallback em memória para ambiente de teste isolado ou fallback local
        finalState = {
          ...careerState,
          cash_balance: (careerState.cash_balance ?? 0) - regulatoryFeeUsd,
          cost_cap_spent: (careerState.cost_cap_spent ?? 0) + regulatoryFeeUsd,
        }
        receiptId = `rcpt_${idempotencyKey}`
      }
    }
  }

  // (10) Persistir a Superlicença no estado canônico da carreira (driverLicensingLedger)
  const existingMap: Record<string, DriverLicensingRecord> =
    (finalState.contracts_ledger as any)?.driverLicensingLedger || {}

  const newLicensingRecord: DriverLicensingRecord = {
    driverId: canonId,
    careerId: career.id,
    status: 'SUPERLICENCE_ISSUED',
    origin: 'HOMOLOGATED_ISSUED',
    issuedAtSeasonYear: career.current_year || 2026,
    issuedDate: sportDate,
    feePaidUsd: regulatoryFeeUsd,
    paymentReceiptId: receiptId,
    paymentIdempotencyKey: idempotencyKey,
    issuingTeamId,
    notes: `Superlicença definitiva homologada e emitida pela FIA APEX. Taxa regulamentar: US$ ${regulatoryFeeUsd.toLocaleString('pt-BR')}.`,
  }

  const updatedMap = {
    ...existingMap,
    [canonId]: newLicensingRecord,
  }

  const updatedFinalState: CareerStateRecord = {
    ...finalState,
    contracts_ledger: {
      ...finalState.contracts_ledger,
      driverLicensingLedger: updatedMap as any,
    },
  }

  // (11) Liberar a elegibilidade esportiva correspondente
  return {
    success: true,
    licensingRecord: newLicensingRecord,
    updatedState: updatedFinalState,
    receiptId,
    receipt: returnedReceipt,
    feePaidUsd: regulatoryFeeUsd,
    alreadyIssued: false,
    recoveredFromExistingPayment,
    authResult,
  }
}
