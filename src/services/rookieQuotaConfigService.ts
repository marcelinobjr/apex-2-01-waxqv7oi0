/**
 * APEX GP Manager 2.0 — ROOKIE-FP-QUOTA-01A
 * Serviço de Parametrização e Publicação do Regulamento de Pilotos Novatos em Treinos Livres
 */

import pb from '@/lib/pocketbase/client'

export const CANONICAL_ROOKIE_CONFIG = {
  defaultMaxAge: 22,
  minMaxAge: 16,
  maxMaxAge: 40,
  defaultFineUsd: 100_000,
  requiredParticipationsPerCar: 2,
  requiredTotalParticipations: 4,
} as const

export const ROOKIE_FP_QUOTA_REGULATORY_CONFIG = {
  maxRookieAge: CANONICAL_ROOKIE_CONFIG.defaultMaxAge,
  defaultFineUsd: CANONICAL_ROOKIE_CONFIG.defaultFineUsd,
  requiredParticipationsPerCar: CANONICAL_ROOKIE_CONFIG.requiredParticipationsPerCar,
  requiredTotalParticipations: CANONICAL_ROOKIE_CONFIG.requiredTotalParticipations,
} as const

export interface RookieQuotaConfigRecord {
  id: string
  rookie_max_age: number
  rookie_fp_fine_usd: number
  previous_max_age?: number
  ruleset_version: string
  author_id?: string
  author_name?: string
  status: 'PUBLISHED' | 'ARCHIVED'
  notes?: string
  published_at?: string
  created: string
  updated: string
}

export interface PublishRookieQuotaInput {
  rookieMaxAge: number
  rookieFpFineUsd?: number
  previousMaxAge?: number
  rulesetVersion?: string
  authorId?: string
  authorName?: string
  notes?: string
}

class RookieQuotaConfigService {
  private cachedConfig: RookieQuotaConfigRecord | null = null
  private cacheTimestamp = 0
  private readonly CACHE_TTL_MS = 10_000 // 10s para revalidação rápida

  /**
   * Obtém a configuração regulamentar de cota de novatos atualmente PUBLICADA no PocketBase.
   * Fallback transparente para o padrão canônico (<= 22 anos, US$ 100.000).
   */
  async getPublishedConfig(forceRefresh = false): Promise<RookieQuotaConfigRecord> {
    const now = Date.now()
    if (!forceRefresh && this.cachedConfig && now - this.cacheTimestamp < this.CACHE_TTL_MS) {
      return this.cachedConfig
    }

    try {
      const records = await pb
        .collection('rookie_quota_config')
        .getFullList<RookieQuotaConfigRecord>({
          filter: 'status = "PUBLISHED"',
          sort: '-published_at,-created',
          limit: 1,
        })

      if (records.length > 0) {
        this.cachedConfig = records[0]
        this.cacheTimestamp = now
        return records[0]
      }
    } catch (err) {
      console.warn(
        '[RookieQuotaConfigService] Não foi possível ler rookie_quota_config do PocketBase:',
        err,
      )
    }

    // Fallback canônico seguro
    const fallback: RookieQuotaConfigRecord = {
      id: 'canonical_default',
      rookie_max_age: CANONICAL_ROOKIE_CONFIG.defaultMaxAge,
      rookie_fp_fine_usd: CANONICAL_ROOKIE_CONFIG.defaultFineUsd,
      previous_max_age: CANONICAL_ROOKIE_CONFIG.defaultMaxAge,
      ruleset_version: '2026.1_PROVISIONAL',
      author_id: 'system',
      author_name: 'Regulamento Canônico FIA APEX',
      status: 'PUBLISHED',
      notes: 'Padrão canônico APEX (Idade máx <= 22 anos, multa de US$ 100.000 por pendência).',
      published_at: new Date().toISOString(),
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    }
    this.cachedConfig = fallback
    this.cacheTimestamp = now
    return fallback
  }

  /**
   * Retorna os parâmetros efetivos para uma carreira específica.
   * Respeita o snapshot congelado da carreira (imutabilidade histórica / isolamento entre carreiras).
   * Se a carreira possuir snapshot congelado em rookie_max_age / rookie_fp_fine_usd ou em rules_frozen,
   * utiliza esses valores. Caso contrário, consulta o regulamento publicado vigente.
   */
  async getEffectiveConfigForCareer(
    careerId?: string,
    fallbackCareerObj?: {
      rookie_max_age?: number
      rookie_fp_fine_usd?: number
      rules_frozen?: { rookieMaxAge?: number; rookieFpFineUsd?: number }
    },
  ): Promise<{ rookieMaxAge: number; rookieFpFineUsd: number }> {
    // 1. Tentar ler do fallbackCareerObj em memória primeiro se fornecido
    if (fallbackCareerObj) {
      const directAge = fallbackCareerObj.rookie_max_age
      const directFine = fallbackCareerObj.rookie_fp_fine_usd
      const rfAge = fallbackCareerObj.rules_frozen?.rookieMaxAge
      const rfFine = fallbackCareerObj.rules_frozen?.rookieFpFineUsd

      const effectiveAge =
        typeof directAge === 'number' &&
        Number.isInteger(directAge) &&
        directAge >= 16 &&
        directAge <= 40
          ? directAge
          : typeof rfAge === 'number' && Number.isInteger(rfAge) && rfAge >= 16 && rfAge <= 40
            ? rfAge
            : null

      const effectiveFine =
        typeof directFine === 'number' && directFine >= 0
          ? directFine
          : typeof rfFine === 'number' && rfFine >= 0
            ? rfFine
            : null

      if (effectiveAge !== null) {
        return {
          rookieMaxAge: effectiveAge,
          rookieFpFineUsd: effectiveFine ?? CANONICAL_ROOKIE_CONFIG.defaultFineUsd,
        }
      }
    }

    // 2. Se houver careerId, tentar buscar do PocketBase
    if (careerId) {
      try {
        const career = await pb.collection('careers').getOne<Record<string, unknown>>(careerId)
        const directAge = career?.rookie_max_age
        const directFine = career?.rookie_fp_fine_usd
        const rf = career?.rules_frozen as
          | { rookieMaxAge?: unknown; rookieFpFineUsd?: unknown }
          | undefined

        const resolvedAge =
          typeof directAge === 'number' &&
          Number.isInteger(directAge) &&
          directAge >= 16 &&
          directAge <= 40
            ? directAge
            : typeof rf?.rookieMaxAge === 'number' &&
                Number.isInteger(rf.rookieMaxAge) &&
                rf.rookieMaxAge >= 16 &&
                rf.rookieMaxAge <= 40
              ? rf.rookieMaxAge
              : null

        const resolvedFine =
          typeof directFine === 'number' && directFine >= 0
            ? directFine
            : typeof rf?.rookieFpFineUsd === 'number' && rf.rookieFpFineUsd >= 0
              ? rf.rookieFpFineUsd
              : null

        if (resolvedAge !== null) {
          return {
            rookieMaxAge: resolvedAge,
            rookieFpFineUsd: resolvedFine ?? CANONICAL_ROOKIE_CONFIG.defaultFineUsd,
          }
        }
      } catch {
        /* continua para o regulamento vigente */
      }
    }

    const published = await this.getPublishedConfig()
    return {
      rookieMaxAge: published.rookie_max_age ?? CANONICAL_ROOKIE_CONFIG.defaultMaxAge,
      rookieFpFineUsd: published.rookie_fp_fine_usd ?? CANONICAL_ROOKIE_CONFIG.defaultFineUsd,
    }
  }

  /**
   * Lista o histórico de configurações regulamentares de cota de novatos.
   */
  async listConfigHistory(): Promise<RookieQuotaConfigRecord[]> {
    try {
      return await pb.collection('rookie_quota_config').getFullList<RookieQuotaConfigRecord>({
        sort: '-published_at,-created',
      })
    } catch (err) {
      console.warn('[RookieQuotaConfigService] Erro ao listar histórico:', err)
      const current = await this.getPublishedConfig()
      return [current]
    }
  }

  /**
   * Publica com segurança uma nova calibração regulamentar:
   * - Valida número inteiro e faixa plausível [16, 40]
   * - Arquiva registros publicados anteriores
   * - Cria o novo registro versionado como PUBLISHED
   * - Invalida cache local
   */
  async publishConfig(input: PublishRookieQuotaInput): Promise<RookieQuotaConfigRecord> {
    const rawAge = Math.round(input.rookieMaxAge)
    if (isNaN(rawAge) || rawAge < 16 || rawAge > 40) {
      throw new Error(
        'A idade regulamentar de novato deve ser um número inteiro entre 16 e 40 anos.',
      )
    }

    const fineUsd =
      typeof input.rookieFpFineUsd === 'number' && input.rookieFpFineUsd >= 0
        ? Math.round(input.rookieFpFineUsd)
        : CANONICAL_ROOKIE_CONFIG.defaultFineUsd

    const nowIso = new Date().toISOString()

    // 1. Arquivar registros atualmente publicados
    try {
      const currentPublished = await pb
        .collection('rookie_quota_config')
        .getFullList<RookieQuotaConfigRecord>({
          filter: 'status = "PUBLISHED"',
        })

      for (const rec of currentPublished) {
        try {
          await pb.collection('rookie_quota_config').update(rec.id, {
            status: 'ARCHIVED',
          })
        } catch (archErr) {
          console.warn('[RookieQuotaConfigService] Aviso ao arquivar registro:', rec.id, archErr)
        }
      }
    } catch {
      /* prossegue com a publicação */
    }

    // 2. Criar novo registro homologado
    const newRecord = await pb.collection('rookie_quota_config').create<RookieQuotaConfigRecord>({
      rookie_max_age: rawAge,
      rookie_fp_fine_usd: fineUsd,
      previous_max_age: input.previousMaxAge ?? (this.cachedConfig?.rookie_max_age || 22),
      ruleset_version: input.rulesetVersion || '2026.1_PROVISIONAL',
      author_id: input.authorId || pb.authStore.record?.id || 'admin',
      author_name:
        input.authorName ||
        pb.authStore.record?.name ||
        pb.authStore.record?.email ||
        'Administrador',
      status: 'PUBLISHED',
      notes:
        input.notes ||
        `Ajuste regulamentar homologado: limite de idade de novato definido para <= ${rawAge} anos. Multa: US$ ${fineUsd.toLocaleString('pt-BR')} por pendência.`,
      published_at: nowIso,
    })

    this.cachedConfig = newRecord
    this.cacheTimestamp = Date.now()

    return newRecord
  }
}

export const rookieQuotaConfigService = new RookieQuotaConfigService()
