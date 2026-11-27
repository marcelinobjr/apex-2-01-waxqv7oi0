/**
 * APEX GP Manager 2.0 — ADM-COMPONENT-WEAR-TUNING-01
 * Serviço de Parametrização e Publicação do Regulamento de Desgaste de Assoalho e Difusor
 */

import pb from '@/lib/pocketbase/client'

export const CANONICAL_BASE_AERO_WEAR_PER_KM = {
  floor: 0.022, // 0,022%/km
  diffuser: 0.02, // 0,020%/km
} as const

export interface AeroWearConfigRecord {
  id: string
  multiplier: number // ex.: 1.0 (100%), 0.75 (75%), 0.5 (50%), 2.0 (200%)
  base_floor_wear_per_km: number // 0.022 fixo
  base_diffuser_wear_per_km: number // 0.020 fixo
  effective_floor_wear_per_km: number // base_floor * multiplier
  effective_diffuser_wear_per_km: number // base_diffuser * multiplier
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

export interface PublishAeroWearInput {
  multiplier: number
  previousMultiplier?: number
  rulesetVersion?: string
  authorId?: string
  authorName?: string
  notes?: string
}

class AeroWearConfigService {
  private cachedConfig: AeroWearConfigRecord | null = null
  private cacheTimestamp = 0
  private readonly CACHE_TTL_MS = 10_000 // 10 segundos para revalidação rápida

  /**
   * PERF-01 (06/11/2026): cache do multiplicador por carreira.
   * O multiplicador é um snapshot congelado da carreira e NÃO muda durante uma sessão,
   * mas antes era buscado com um getOne('careers') a cada chamada — uma requisição HTTP
   * extra por sessão do fim de semana. TTL longo porque o valor é imutável na prática.
   */
  private careerMultiplierCache = new Map<string, { value: number; at: number }>()
  private readonly CAREER_CACHE_TTL_MS = 5 * 60_000 // 5 minutos

  /**
   * Obtém a configuração regulamentar de Assoalho e Difusor atualmente PUBLICADA.
   * Prioriza leitura do PocketBase; fallback transparente para a calibração canônica (100% / 0,022% e 0,020%/km).
   */
  async getPublishedConfig(forceRefresh = false): Promise<AeroWearConfigRecord> {
    const now = Date.now()
    if (!forceRefresh && this.cachedConfig && now - this.cacheTimestamp < this.CACHE_TTL_MS) {
      return this.cachedConfig
    }

    try {
      const records = await pb.collection('aero_wear_config').getFullList<AeroWearConfigRecord>({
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
        '[AeroWearConfigService] Não foi possível ler aero_wear_config do PocketBase:',
        err,
      )
    }

    // Fallback canônico seguro (100%)
    const fallback: AeroWearConfigRecord = {
      id: 'canonical_default',
      multiplier: 1.0,
      base_floor_wear_per_km: CANONICAL_BASE_AERO_WEAR_PER_KM.floor,
      base_diffuser_wear_per_km: CANONICAL_BASE_AERO_WEAR_PER_KM.diffuser,
      effective_floor_wear_per_km: CANONICAL_BASE_AERO_WEAR_PER_KM.floor,
      effective_diffuser_wear_per_km: CANONICAL_BASE_AERO_WEAR_PER_KM.diffuser,
      previous_multiplier: 1.0,
      ruleset_version: '2026.1_PROVISIONAL',
      author_id: 'system',
      author_name: 'Regulamento Canônico FIA APEX',
      status: 'PUBLISHED',
      notes: 'Padrão canônico 100% (Assoalho 0,022%/km, Difusor 0,020%/km)',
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
   * Se a carreira tiver snapshot próprio congelado (aero_wear_multiplier ou rules_frozen.aeroWearMultiplier),
   * preserva o snapshot da carreira; senão, consulta o regulamento publicado vigente.
   */
  async getEffectiveMultiplierForCareer(careerId?: string): Promise<number> {
    if (careerId) {
      // PERF-01: reutiliza o snapshot já resolvido dentro da janela de cache
      const cached = this.careerMultiplierCache.get(careerId)
      if (cached && Date.now() - cached.at < this.CAREER_CACHE_TTL_MS) {
        return cached.value
      }

      try {
        const career = await pb.collection('careers').getOne<Record<string, unknown>>(careerId)
        // 1. Snapshot direto por carreira no campo dedicado
        const directVal = career?.aero_wear_multiplier
        if (typeof directVal === 'number' && directVal >= 0.5 && directVal <= 2.0) {
          this.careerMultiplierCache.set(careerId, { value: directVal, at: Date.now() })
          return directVal
        }
        // 2. Snapshot dentro de rules_frozen se existir
        const rf = career?.rules_frozen as { aeroWearMultiplier?: unknown } | undefined
        if (rf && typeof rf.aeroWearMultiplier === 'number') {
          const val = rf.aeroWearMultiplier
          if (val >= 0.5 && val <= 2.0) {
            this.careerMultiplierCache.set(careerId, { value: val, at: Date.now() })
            return val
          }
        }
      } catch {
        /* continua para o regulamento vigente */
      }
    }

    const current = await this.getPublishedConfig()
    const resolved = current.multiplier ?? 1.0
    if (careerId) {
      this.careerMultiplierCache.set(careerId, { value: resolved, at: Date.now() })
    }
    return resolved
  }

  /** PERF-01: descarta o cache de uma carreira (usar após publicar novo regulamento). */
  invalidateCareerCache(careerId?: string): void {
    if (careerId) this.careerMultiplierCache.delete(careerId)
    else this.careerMultiplierCache.clear()
  }

  /**
   * Lista o histórico completo de configurações de desgaste de assoalho e difusor.
   */
  async listConfigHistory(): Promise<AeroWearConfigRecord[]> {
    try {
      return await pb.collection('aero_wear_config').getFullList<AeroWearConfigRecord>({
        sort: '-published_at,-created',
      })
    } catch (err) {
      console.warn('[AeroWearConfigService] Erro ao listar histórico:', err)
      const current = await this.getPublishedConfig()
      return [current]
    }
  }

  /**
   * Publica com segurança uma nova calibração regulamentar para assoalho e difusor:
   * - Arquiva registros publicados anteriores
   * - Cria o novo registro versionado como PUBLISHED
   * - Invalida cache local
   */
  async publishConfig(input: PublishAeroWearInput): Promise<AeroWearConfigRecord> {
    const rawClamped = Math.max(0.5, Math.min(2.0, Math.round(input.multiplier * 1000) / 1000))
    const effectiveFloorWear =
      Math.round(CANONICAL_BASE_AERO_WEAR_PER_KM.floor * rawClamped * 100000) / 100000
    const effectiveDiffuserWear =
      Math.round(CANONICAL_BASE_AERO_WEAR_PER_KM.diffuser * rawClamped * 100000) / 100000
    const nowIso = new Date().toISOString()

    // 1. Arquivar registros atualmente publicados
    try {
      const currentPublished = await pb
        .collection('aero_wear_config')
        .getFullList<AeroWearConfigRecord>({
          filter: 'status = "PUBLISHED"',
        })

      for (const rec of currentPublished) {
        try {
          await pb.collection('aero_wear_config').update(rec.id, {
            status: 'ARCHIVED',
          })
        } catch (archErr) {
          console.warn('[AeroWearConfigService] Aviso ao arquivar registro:', rec.id, archErr)
        }
      }
    } catch {
      /* prossegue com a criação */
    }

    // 2. Criar novo registro homologado
    const newRecord = await pb.collection('aero_wear_config').create<AeroWearConfigRecord>({
      multiplier: rawClamped,
      base_floor_wear_per_km: CANONICAL_BASE_AERO_WEAR_PER_KM.floor,
      base_diffuser_wear_per_km: CANONICAL_BASE_AERO_WEAR_PER_KM.diffuser,
      effective_floor_wear_per_km: effectiveFloorWear,
      effective_diffuser_wear_per_km: effectiveDiffuserWear,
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
        `Ajuste regulamentar homologado: ${(rawClamped * 100).toFixed(1)}% do desgaste-base (Assoalho ${effectiveFloorWear}%/km, Difusor ${effectiveDiffuserWear}%/km).`,
      published_at: nowIso,
    })

    this.cachedConfig = newRecord
    this.cacheTimestamp = Date.now()

    return newRecord
  }
}

export const aeroWearConfigService = new AeroWearConfigService()
