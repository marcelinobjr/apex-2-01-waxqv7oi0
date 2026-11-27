/**
 * superlicenceConfigService.ts — APEX GP Manager 2.0 (ACADEMY-01C1 - BLOCO B)
 *
 * Serviço de Parametrização e Consulta do Regulamento de Superlicença FIA APEX.
 * Consulta a coleção versionada superlicence_config semeada na migração 0037.
 */

import pb from '@/lib/pocketbase/client'
import { SUPERLICENCE_REGULATORY_CONFIG } from '@/services/superlicenceService'

export interface SuperlicenceConfigRecord {
  id: string
  min_age_provisional_fp: number
  min_km_provisional_fp: number
  min_age_full_superlicence: number
  min_km_full_superlicence: number
  superlicence_fee_usd: number
  academy_max_age_inclusive: number
  ruleset_version: string
  author_id?: string
  author_name?: string
  status: 'PUBLISHED' | 'ARCHIVED'
  notes?: string
  published_at?: string
  created?: string
  updated?: string
}

export interface PublishSuperlicenceConfigInput {
  minAgeProvisionalFp: number
  minKmProvisionalFp: number
  minAgeFullSuperlicence: number
  minKmFullSuperlicence: number
  superlicenceFeeUsd: number
  academyMaxAgeInclusive?: number
  rulesetVersion?: string
  authorId?: string
  authorName?: string
  notes?: string
}

class SuperlicenceConfigService {
  private cachedConfig: SuperlicenceConfigRecord | null = null
  private cacheTimestamp = 0
  private readonly CACHE_TTL_MS = 10_000 // 10s TTL para revalidação rápida

  /**
   * Obtém a configuração regulamentar de Superlicença atualmente PUBLICADA no PocketBase.
   * Fallback transparente para o padrão canônico (17a, 300km TL1, 17a, 1200km SL, US$ 50.000 taxa, 22a Academia).
   */
  async getPublishedConfig(forceRefresh = false): Promise<SuperlicenceConfigRecord> {
    const now = Date.now()
    if (!forceRefresh && this.cachedConfig && now - this.cacheTimestamp < this.CACHE_TTL_MS) {
      return this.cachedConfig
    }

    try {
      const records = await pb
        .collection('superlicence_config')
        .getFullList<SuperlicenceConfigRecord>({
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
      // Falha esperada em ambiente isolado/offline ou quando PocketBase não possui a coleção na instância de teste
      // console.warn('[SuperlicenceConfigService] PocketBase superlicence_config indisponível:', err)
    }

    // Fallback canônico seguro alinhado com a migração 0037
    const fallback: SuperlicenceConfigRecord = {
      id: 'canonical_default_superlicence',
      min_age_provisional_fp: SUPERLICENCE_REGULATORY_CONFIG.minAgeProvisionalFp,
      min_km_provisional_fp: SUPERLICENCE_REGULATORY_CONFIG.minKmProvisionalFp,
      min_age_full_superlicence: SUPERLICENCE_REGULATORY_CONFIG.minAgeFullSuperlicence,
      min_km_full_superlicence: SUPERLICENCE_REGULATORY_CONFIG.minKmFullSuperlicence,
      superlicence_fee_usd: SUPERLICENCE_REGULATORY_CONFIG.superlicenceFeeUsd,
      academy_max_age_inclusive: SUPERLICENCE_REGULATORY_CONFIG.academyMaxAgeInclusive,
      ruleset_version: '2026.1_PROVISIONAL',
      author_id: 'system_seed',
      author_name: 'Regulamento Canônico FIA APEX',
      status: 'PUBLISHED',
      notes:
        'Regulamento Canônico APEX ACADEMY-01C1: TL1 (17a/300km), Superlicença (17a/1200km, US$ 50k), Academia <= 22a.',
      published_at: new Date().toISOString(),
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    }
    this.cachedConfig = fallback
    this.cacheTimestamp = now
    return fallback
  }

  /**
   * Obtém a taxa regulamentar da temporada/carreira de forma resiliente.
   * Respeita freeze regulamentar da carreira se houver, ou consulta a configuração publicada.
   */
  async getEffectiveSuperlicenceFee(params?: {
    careerRulesFrozen?: Record<string, unknown>
    fallbackFee?: number
  }): Promise<number> {
    if (params?.fallbackFee !== undefined && params.fallbackFee >= 0) {
      return params.fallbackFee
    }

    const frozenFee = params?.careerRulesFrozen?.superlicenceFeeUsd
    if (typeof frozenFee === 'number' && frozenFee >= 0) {
      return frozenFee
    }

    const published = await this.getPublishedConfig()
    return published.superlicence_fee_usd ?? SUPERLICENCE_REGULATORY_CONFIG.superlicenceFeeUsd
  }

  /**
   * Retorna os parâmetros regulamentares efetivos para uma carreira específica.
   * Respeita snapshots congelados em career.rules_frozen para garantir que temporadas
   * passadas ou em andamento não sejam alteradas retroativamente.
   */
  async getEffectiveConfigForCareer(careerRulesFrozen?: Record<string, unknown>): Promise<{
    minAgeProvisionalFp: number
    minKmProvisionalFp: number
    minAgeFullSuperlicence: number
    minKmFullSuperlicence: number
    superlicenceFeeUsd: number
    academyMaxAgeInclusive: number
  }> {
    const published = await this.getPublishedConfig()

    const frozenMinAgeFp = careerRulesFrozen?.minAgeProvisionalFp as number | undefined
    const frozenMinKmFp = careerRulesFrozen?.minKmProvisionalFp as number | undefined
    const frozenMinAgeSl = careerRulesFrozen?.minAgeFullSuperlicence as number | undefined
    const frozenMinKmSl = careerRulesFrozen?.minKmFullSuperlicence as number | undefined
    const frozenFee = careerRulesFrozen?.superlicenceFeeUsd as number | undefined
    const frozenAcademyAge = careerRulesFrozen?.academyMaxAgeInclusive as number | undefined

    return {
      minAgeProvisionalFp:
        typeof frozenMinAgeFp === 'number' && frozenMinAgeFp >= 15
          ? frozenMinAgeFp
          : (published.min_age_provisional_fp ??
            SUPERLICENCE_REGULATORY_CONFIG.minAgeProvisionalFp),
      minKmProvisionalFp:
        typeof frozenMinKmFp === 'number' && frozenMinKmFp >= 100
          ? frozenMinKmFp
          : (published.min_km_provisional_fp ?? SUPERLICENCE_REGULATORY_CONFIG.minKmProvisionalFp),
      minAgeFullSuperlicence:
        typeof frozenMinAgeSl === 'number' && frozenMinAgeSl >= 15
          ? frozenMinAgeSl
          : (published.min_age_full_superlicence ??
            SUPERLICENCE_REGULATORY_CONFIG.minAgeFullSuperlicence),
      minKmFullSuperlicence:
        typeof frozenMinKmSl === 'number' && frozenMinKmSl >= 300
          ? frozenMinKmSl
          : (published.min_km_full_superlicence ??
            SUPERLICENCE_REGULATORY_CONFIG.minKmFullSuperlicence),
      superlicenceFeeUsd:
        typeof frozenFee === 'number' && frozenFee >= 0
          ? frozenFee
          : (published.superlicence_fee_usd ?? SUPERLICENCE_REGULATORY_CONFIG.superlicenceFeeUsd),
      academyMaxAgeInclusive:
        typeof frozenAcademyAge === 'number' && frozenAcademyAge >= 18
          ? frozenAcademyAge
          : (published.academy_max_age_inclusive ??
            SUPERLICENCE_REGULATORY_CONFIG.academyMaxAgeInclusive),
    }
  }

  /**
   * Lista o histórico de configurações regulamentares de Superlicença no PocketBase.
   */
  async listConfigHistory(): Promise<SuperlicenceConfigRecord[]> {
    try {
      return await pb.collection('superlicence_config').getFullList<SuperlicenceConfigRecord>({
        sort: '-published_at,-created',
      })
    } catch (err) {
      console.warn('[SuperlicenceConfigService] Erro ao listar histórico:', err)
      const current = await this.getPublishedConfig()
      return [current]
    }
  }

  /**
   * Publica com segurança uma nova calibração regulamentar:
   * - Valida números inteiros e faixas regulamentares
   * - Arquiva registros publicados anteriores
   * - Cria o novo registro versionado como PUBLISHED
   * - Invalida cache local
   */
  async publishConfig(input: PublishSuperlicenceConfigInput): Promise<SuperlicenceConfigRecord> {
    const minAgeFp = Math.round(input.minAgeProvisionalFp)
    const minKmFp = Math.round(input.minKmProvisionalFp)
    const minAgeSl = Math.round(input.minAgeFullSuperlicence)
    const minKmSl = Math.round(input.minKmFullSuperlicence)
    const feeUsd = Math.round(input.superlicenceFeeUsd)
    const academyAge = Math.round(
      input.academyMaxAgeInclusive ?? SUPERLICENCE_REGULATORY_CONFIG.academyMaxAgeInclusive,
    )

    if (isNaN(minAgeFp) || minAgeFp < 15 || minAgeFp > 25) {
      throw new Error('A idade mínima para TL1 deve ser um número inteiro entre 15 e 25 anos.')
    }
    if (isNaN(minKmFp) || minKmFp < 100 || minKmFp > 2000) {
      throw new Error('A quilometragem mínima para TL1 deve estar entre 100 e 2.000 km.')
    }
    if (isNaN(minAgeSl) || minAgeSl < 15 || minAgeSl > 25) {
      throw new Error(
        'A idade mínima para Superlicença deve ser um número inteiro entre 15 e 25 anos.',
      )
    }
    if (isNaN(minKmSl) || minKmSl < 300 || minKmSl > 5000) {
      throw new Error('A quilometragem mínima para Superlicença deve estar entre 300 e 5.000 km.')
    }
    if (isNaN(feeUsd) || feeUsd < 0) {
      throw new Error('A taxa da Superlicença deve ser um valor maior ou igual a zero.')
    }

    const nowIso = new Date().toISOString()

    // 1. Arquivar registros atualmente publicados
    try {
      const currentPublished = await pb
        .collection('superlicence_config')
        .getFullList<SuperlicenceConfigRecord>({
          filter: 'status = "PUBLISHED"',
        })

      for (const rec of currentPublished) {
        try {
          await pb.collection('superlicence_config').update(rec.id, {
            status: 'ARCHIVED',
          })
        } catch (archErr) {
          console.warn('[SuperlicenceConfigService] Aviso ao arquivar registro:', rec.id, archErr)
        }
      }
    } catch {
      /* prossegue com a publicação */
    }

    // 2. Criar novo registro homologado
    const newRecord = await pb.collection('superlicence_config').create<SuperlicenceConfigRecord>({
      min_age_provisional_fp: minAgeFp,
      min_km_provisional_fp: minKmFp,
      min_age_full_superlicence: minAgeSl,
      min_km_full_superlicence: minKmSl,
      superlicence_fee_usd: feeUsd,
      academy_max_age_inclusive: academyAge,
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
        `Ajuste regulamentar homologado: TL1 (${minAgeFp}a/${minKmFp}km), Superlicença (${minAgeSl}a/${minKmSl}km, US$ ${feeUsd.toLocaleString('pt-BR')}), Academia <= ${academyAge}a.`,
      published_at: nowIso,
    })

    this.cachedConfig = newRecord
    this.cacheTimestamp = Date.now()

    return newRecord
  }
}

export const superlicenceConfigService = new SuperlicenceConfigService()
