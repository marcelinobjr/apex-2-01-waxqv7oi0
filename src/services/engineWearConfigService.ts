/**
 * APEX GP Manager 2.0 — ADM-ENGINE-WEAR-TUNING-01
 * Serviço de Parametrização e Publicação do Regulamento de Desgaste dos Motores
 */

import pb from '@/lib/pocketbase/client'

export const CANONICAL_BASE_WEAR_PER_KM = 0.055 // 0,055%/km

export interface EngineWearConfigRecord {
  id: string
  multiplier: number // ex.: 1.0 (100%), 0.75 (75%), 0.65 (65%), 0.5 (50%), 2.0 (200%)
  base_wear_per_km: number // 0.055 fixo
  effective_wear_per_km: number // base_wear_per_km * multiplier
  previous_multiplier?: number
  ruleset_version: string
  author_id?: string
  author_name?: string
  status: 'PUBLISHED' | 'ARCHIVED'
  notes?: string
  published_at?: string
  created: string
  updated: string
}

export interface PublishEngineWearInput {
  multiplier: number
  previousMultiplier?: number
  rulesetVersion?: string
  authorId?: string
  authorName?: string
  notes?: string
}

class EngineWearConfigService {
  private cachedConfig: EngineWearConfigRecord | null = null
  private cacheTimestamp = 0
  private readonly CACHE_TTL_MS = 10_000 // 10 segundos para revalidação rápida

  /**
   * Obtém a configuração regulamentar atualmente PUBLICADA.
   * Prioriza leitura do PocketBase; fallback transparente para a calibração canônica (100% / 0,055%/km).
   */
  async getPublishedConfig(forceRefresh = false): Promise<EngineWearConfigRecord> {
    const now = Date.now()
    if (!forceRefresh && this.cachedConfig && now - this.cacheTimestamp < this.CACHE_TTL_MS) {
      return this.cachedConfig
    }

    try {
      const records = await pb
        .collection('engine_wear_config')
        .getFullList<EngineWearConfigRecord>({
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
        '[EngineWearConfigService] Não foi possível ler engine_wear_config do PocketBase:',
        err,
      )
    }

    // Fallback canônico seguro
    const fallback: EngineWearConfigRecord = {
      id: 'canonical_default',
      multiplier: 1.0,
      base_wear_per_km: CANONICAL_BASE_WEAR_PER_KM,
      effective_wear_per_km: CANONICAL_BASE_WEAR_PER_KM,
      previous_multiplier: 1.0,
      ruleset_version: '2026.1_PROVISIONAL',
      author_id: 'system',
      author_name: 'Regulamento Canônico FIA APEX',
      status: 'PUBLISHED',
      notes: 'Padrão canônico 100% (0,055%/km)',
      published_at: new Date().toISOString(),
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    }
    this.cachedConfig = fallback
    this.cacheTimestamp = now
    return fallback
  }

  /**
   * Retorna o multiplicador efetivo para uma carreira específica.
   * Se a carreira tiver snapshot próprio congelado (engine_wear_multiplier ou rules_frozen.engineWearMultiplier),
   * preserva o snapshot da carreira; senão, consulta o regulamento publicado vigente.
   */
  async getEffectiveMultiplierForCareer(careerId?: string): Promise<number> {
    if (careerId) {
      try {
        const career = await pb.collection('careers').getOne<Record<string, unknown>>(careerId)
        // 1. Snapshot direto por carreira no campo dedicado
        const directVal = career?.engine_wear_multiplier
        if (typeof directVal === 'number' && directVal >= 0.5 && directVal <= 2.0) {
          return directVal
        }
        // 2. Snapshot dentro de rules_frozen se existir
        const rf = career?.rules_frozen as { engineWearMultiplier?: unknown } | undefined
        if (rf && typeof rf.engineWearMultiplier === 'number') {
          const val = rf.engineWearMultiplier
          if (val >= 0.5 && val <= 2.0) {
            return val
          }
        }
      } catch {
        /* continua para o regulamento vigente */
      }
    }

    const current = await this.getPublishedConfig()
    return current.multiplier ?? 1.0
  }

  /**
   * Lista o histórico completo de configurações de desgaste (publicadas e arquivadas).
   */
  async listConfigHistory(): Promise<EngineWearConfigRecord[]> {
    try {
      return await pb.collection('engine_wear_config').getFullList<EngineWearConfigRecord>({
        sort: '-published_at,-created',
      })
    } catch (err) {
      console.warn('[EngineWearConfigService] Erro ao listar histórico:', err)
      const current = await this.getPublishedConfig()
      return [current]
    }
  }

  /**
   * Publica com segurança uma nova calibração regulamentar:
   * - Arquiva registros publicados anteriores
   * - Cria o novo registro versionado como PUBLISHED
   * - Invalida cache local
   */
  async publishConfig(input: PublishEngineWearInput): Promise<EngineWearConfigRecord> {
    const rawClamped = Math.max(0.5, Math.min(2.0, Math.round(input.multiplier * 1000) / 1000))
    const effectiveWear = Math.round(CANONICAL_BASE_WEAR_PER_KM * rawClamped * 100000) / 100000
    const nowIso = new Date().toISOString()

    // 1. Arquivar registros atualmente publicados
    try {
      const currentPublished = await pb
        .collection('engine_wear_config')
        .getFullList<EngineWearConfigRecord>({
          filter: 'status = "PUBLISHED"',
        })

      for (const rec of currentPublished) {
        try {
          await pb.collection('engine_wear_config').update(rec.id, {
            status: 'ARCHIVED',
          })
        } catch (archErr) {
          console.warn('[EngineWearConfigService] Aviso ao arquivar registro:', rec.id, archErr)
        }
      }
    } catch {
      /* prossegue com a criação */
    }

    // 2. Criar novo registro homologado
    const newRecord = await pb.collection('engine_wear_config').create<EngineWearConfigRecord>({
      multiplier: rawClamped,
      base_wear_per_km: CANONICAL_BASE_WEAR_PER_KM,
      effective_wear_per_km: effectiveWear,
      previous_multiplier: input.previousMultiplier ?? (this.cachedConfig?.multiplier || 1.0),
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
        `Ajuste regulamentar homologado: ${(rawClamped * 100).toFixed(1)}% do desgaste-base.`,
      published_at: nowIso,
    })

    this.cachedConfig = newRecord
    this.cacheTimestamp = Date.now()

    return newRecord
  }
}

export const engineWearConfigService = new EngineWearConfigService()
