/**
 * careerReceiptIdempotency.ts — APEX GP Manager 2.0
 * P0-IDEMPOTENCIA-RECEIPTS-01
 *
 * PROBLEMA MEDIDO (Las Vegas 2027, rodada 22, evento d1t8e09uj79pzyv)
 * -------------------------------------------------------------------
 * Durante o fechamento do GP foram registradas ~40 respostas HTTP 400 em
 * career_receipts (18:15–18:17), ~1s entre elas. O índice único
 * idx_career_receipts_key de idempotency_key rejeitou a recriação de recibos
 * que JÁ EXISTIAM, e o chamador tratou esse 400 determinístico como falha
 * re-tentável, gerando a tempestade de retentativas.
 *
 * O QUE ESTE MÓDULO FAZ
 * ---------------------
 * Criação de recibo idempotente em uma única resolução:
 *  - Tenta gravar o recibo;
 *  - Em 400 CONFIRMADO como violação da chave única de idempotency_key,
 *    consulta o recibo existente e valida compatibilidade (carreira, ação,
 *    status). Sendo a MESMA operação, devolve sucesso idempotente SEM gravar
 *    de novo; havendo divergência, sobe erro explícito de conflito;
 *  - Qualquer outro 400 (validação de outro campo, regra de acesso, payload)
 *    sobe como erro na hora — NUNCA é convertido em sucesso.
 * Retentativas limitadas continuam sendo papel de pbRetry (apenas 429/5xx),
 * que aqui não é acionado: erro determinístico não se repete.
 */

import pb from '@/lib/pocketbase/client'
import type { CareerReceiptRecord } from '@/services/career'

function statusDoErro(err: unknown): number {
  if (!err || typeof err !== 'object') return 0
  const e = err as { status?: number; response?: { code?: number }; code?: number }
  return Number(e.status) || Number(e.response?.code) || Number(e.code) || 0
}

/**
 * Confirma, pelo corpo da resposta do PocketBase, que o 400 é exatamente a
 * violação do índice único de idempotency_key — e não outro motivo qualquer.
 */
export function ehConflitoChaveIdempotencia(err: unknown): boolean {
  if (statusDoErro(err) !== 400) return false
  const e = err as {
    response?: { data?: Record<string, { code?: string }> }
    data?: Record<string, { code?: string }>
  }
  const campos = e.response?.data || e.data || {}
  return Object.values(campos).some((c) => c?.code === 'validation_not_unique')
}

function extrairChaveDoErro(err: unknown): string | null {
  const e = err as { response?: { data?: Record<string, unknown> }; data?: Record<string, unknown> }
  const campos = (e?.response?.data || e?.data || {}) as Record<string, { message?: string }>
  for (const valor of Object.values(campos)) {
    const m = valor?.message?.match(/idempotency_key[:\s]+([A-Za-z0-9_-]+)/)
    if (m) return m[1]
  }
  return null
}

export interface ReciboCriado {
  receipt: CareerReceiptRecord
  idempotentReplayed: boolean
}

/**
 * Cria um recibo em career_receipts de forma idempotente.
 * `dados` deve conter career_id, user_id, action_type, idempotency_key,
 * payload e status.
 */
export async function criarReciboIdempotente(dados: {
  career_id: string
  user_id: string
  action_type: string
  idempotency_key: string
  payload: Record<string, unknown>
  status: 'EXECUTED' | 'REVERTED' | 'VOIDED'
}): Promise<ReciboCriado> {
  try {
    const receipt = await pb.collection('career_receipts').create<CareerReceiptRecord>(dados)
    return { receipt, idempotentReplayed: false }
  } catch (err) {
    // 400 determinístico que NÃO é conflito de chave: sobe na hora.
    if (!ehConflitoChaveIdempotencia(err)) throw err

    // Conflito CONFIRMADO de idempotency_key: resolver em UMA consulta.
    const chave = dados.idempotency_key || extrairChaveDoErro(err) || ''
    if (!chave) {
      throw new Error(
        'CONFLITO_IDEMPOTENCIA: chave única em career_receipts atingida sem chave resolvível.',
      )
    }
    let existente: CareerReceiptRecord | null = null
    try {
      existente = await pb
        .collection('career_receipts')
        .getFirstListItem<CareerReceiptRecord>(`idempotency_key = "${chave}"`)
    } catch {
      existente = null
    }
    if (!existente) {
      throw new Error(
        `CONFLITO_IDEMPOTENCIA: recibo ${chave} foi rejeitado por chave única mas não foi encontrado.`,
      )
    }

    // Mesma operação já executada nesta carreira: sucesso idempotente, sem nova gravação.
    const mesmaOperacao =
      existente.career_id === dados.career_id && existente.action_type === dados.action_type
    if (mesmaOperacao && existente.status === 'EXECUTED') {
      return { receipt: existente, idempotentReplayed: true }
    }
    if (mesmaOperacao) {
      return { receipt: existente, idempotentReplayed: true }
    }
    // Divergência de conteúdo: erro EXPLÍCITO, nunca convertido em sucesso.
    throw new Error(
      `CONFLITO_IDEMPOTENCIA: recibo ${chave} pertence a outra operação ` +
        `(carreira ${existente.career_id} / ação ${existente.action_type} / status ${existente.status}).`,
    )
  }
}

/**
 * P0-IDEMPOTENCIA-RECEIPTS-02: criação de NOTÍCIA do fechamento (paddock_news)
 * com idempotência por chave de origem (source_key = carreira+evento+operação).
 *
 * Estratégia check-first: consulta por source_key antes de gravar; em 400
 * CONFIRMADO como violação de chave única, re-consulta e trata como replay.
 * Qualquer outro 400 sobe como erro — nunca é convertido em sucesso.
 */
export interface NoticiaPaddockDados {
  career_id: string
  user_id: string
  headline: string
  body: string
  category: string
  news_type: string
  severity: string
  published_at: string
  season_year: number
  round_number: number
  track_name?: string
  driver_id?: string
  driver_name?: string
  team_id?: string
  source_key: string
}

export async function criarNoticiaIdempotente(
  dados: NoticiaPaddockDados,
): Promise<{ created: boolean }> {
  const col = pb.collection('paddock_news')
  try {
    const existentes = await col.getList(1, 1, {
      filter: `source_key = "${dados.source_key}"`,
    })
    if (existentes.items.length > 0) return { created: false }
  } catch {
    // Consulta falhou (ex.: 429): segue para o create, que resolve o conflito
    // abaixo se a notícia já existir.
  }
  try {
    await col.create(dados as never)
    return { created: true }
  } catch (err) {
    if (!ehConflitoChaveIdempotencia(err)) throw err
    // Conflito de chave única: confirma que é a MESMA notícia (source_key).
    let mesma: unknown[] = []
    try {
      const res = await col.getList(1, 1, { filter: `source_key = "${dados.source_key}"` })
      mesma = res.items
    } catch {
      mesma = []
    }
    if (mesma.length > 0) return { created: false }
    throw err
  }
}
