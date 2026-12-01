/**
 * Sistema Canônico de Calendários Oficiais e Formatos de Fim de Semana - APEX GP Manager 2.0
 * Conforme Lote APEX 2.0 — ADM-CALENDAR-01 e Documento Mestre v2.2 (Perfil APEX/2026)
 *
 * Contratos de Formatos:
 * - GP CONVENCIONAL: TL1 → TL2 → TL3 → Q1 → Q2 → Q3 → Corrida
 * - GP COM SPRINT:   TL1 → SQ1 → SQ2 → SQ3 → Sprint → Q1 → Q2 → Q3 → Corrida
 *
 * Invariantes:
 * 1. 24 etapas no campeonato canônico.
 * 2. Adelaide (CIR-0033) e Brasília (CIR-0041) permanecem inativas (active=false) e indisponíveis.
 * 3. Sem circuitos duplicados no mesmo calendário por padrão.
 * 4. Sem autopreenchimento automático sem preset explícito ou escolha do ADM.
 * 5. Quantidade de Sprints configurável pelo ADM (não fixada em código).
 * 6. Preparação dos metadados para que o Race Engine execute as sessões no lote RACE-WEEKEND-01A.
 */

import pb from '@/lib/pocketbase/client'
import { activeCircuits, getCircuitById } from '@/data/game'

export type WeekendFormatType = 'CONVENTIONAL' | 'SPRINT'

export interface SessionContractMeta {
  code: string // 'TL1' | 'TL2' | 'TL3' | 'SQ1' | 'SQ2' | 'SQ3' | 'Sprint' | 'Q1' | 'Q2' | 'Q3' | 'Corrida'
  name: string
  sessionType: 'FP' | 'QUALIFYING' | 'SPRINT' | 'RACE'
  durationMinutes?: number
  order: number
  referenceRegulation: string // 'APEX/2026 Doc Mestre v2.2'
}

/**
 * Sequência exata de sessões canônicas para GP CONVENCIONAL
 * TL1 → TL2 → TL3 → Q1 → Q2 → Q3 → Corrida
 */
export const CONVENTIONAL_SESSIONS: SessionContractMeta[] = [
  {
    code: 'TL1',
    name: 'Treino Livre 1',
    sessionType: 'FP',
    durationMinutes: 60,
    order: 1,
    referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
  },
  {
    code: 'TL2',
    name: 'Treino Livre 2',
    sessionType: 'FP',
    durationMinutes: 60,
    order: 2,
    referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
  },
  {
    code: 'TL3',
    name: 'Treino Livre 3',
    sessionType: 'FP',
    durationMinutes: 60,
    order: 3,
    referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
  },
  {
    code: 'Q1',
    name: 'Classificação Q1',
    sessionType: 'QUALIFYING',
    durationMinutes: 18,
    order: 4,
    referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
  },
  {
    code: 'Q2',
    name: 'Classificação Q2',
    sessionType: 'QUALIFYING',
    durationMinutes: 15,
    order: 5,
    referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
  },
  {
    code: 'Q3',
    name: 'Classificação Q3',
    sessionType: 'QUALIFYING',
    durationMinutes: 12,
    order: 6,
    referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
  },
  {
    code: 'Corrida',
    name: 'Grande Prêmio (Corrida Principal)',
    sessionType: 'RACE',
    order: 7,
    referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
  },
]

/**
 * Sequência exata de sessões canônicas para GP COM SPRINT
 * TL1 → SQ1 → SQ2 → SQ3 → Sprint → Q1 → Q2 → Q3 → Corrida
 */
export const SPRINT_SESSIONS: SessionContractMeta[] = [
  {
    code: 'TL1',
    name: 'Treino Livre 1',
    sessionType: 'FP',
    durationMinutes: 60,
    order: 1,
    referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
  },
  {
    code: 'SQ1',
    name: 'Qualificação Sprint SQ1',
    sessionType: 'QUALIFYING',
    durationMinutes: 12,
    order: 2,
    referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
  },
  {
    code: 'SQ2',
    name: 'Qualificação Sprint SQ2',
    sessionType: 'QUALIFYING',
    durationMinutes: 10,
    order: 3,
    referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
  },
  {
    code: 'SQ3',
    name: 'Qualificação Sprint SQ3',
    sessionType: 'QUALIFYING',
    durationMinutes: 8,
    order: 4,
    referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
  },
  {
    code: 'Sprint',
    name: 'Corrida Sprint (100 km)',
    sessionType: 'SPRINT',
    order: 5,
    referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
  },
  {
    code: 'Q1',
    name: 'Classificação GP Q1',
    sessionType: 'QUALIFYING',
    durationMinutes: 18,
    order: 6,
    referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
  },
  {
    code: 'Q2',
    name: 'Classificação GP Q2',
    sessionType: 'QUALIFYING',
    durationMinutes: 15,
    order: 7,
    referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
  },
  {
    code: 'Q3',
    name: 'Classificação GP Q3',
    sessionType: 'QUALIFYING',
    durationMinutes: 12,
    order: 8,
    referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
  },
  {
    code: 'Corrida',
    name: 'Grande Prêmio (Corrida Principal)',
    sessionType: 'RACE',
    order: 9,
    referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
  },
]

export function getWeekendSessions(format: WeekendFormatType): SessionContractMeta[] {
  return format === 'SPRINT' ? [...SPRINT_SESSIONS] : [...CONVENTIONAL_SESSIONS]
}

export interface CalendarRoundConfig {
  round: number
  circuit_id: string
  track_name: string
  country_code: string
  country_name: string
  length_km: number
  laps: number
  format: WeekendFormatType
  has_sprint: boolean
  sessions: SessionContractMeta[]
  notes?: string
}

export interface OfficialCalendarRecord {
  id: string
  year: number
  universe_type: string
  version: number
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'
  name: string
  rounds_count: number
  sprints_count: number
  rounds: CalendarRoundConfig[]
  notes?: string
  published_at?: string
  created: string
  updated: string
}

export interface FrozenCalendarSnapshot {
  calendarId?: string
  year: number
  universeType: string
  version: number
  roundsCount: number
  sprintsCount: number
  rounds: CalendarRoundConfig[]
  frozenAt: string
}

/**
 * Cria a configuração padrão canônica de 24 etapas para fallback ou inicialização manual
 */
/**
 * Circuitos com Sprint no calendário 2026 APROVADO pelo proprietário.
 *
 * A Sprint é vinculada ao CIRCUITO, não à posição no calendário. Antes o preset
 * usava números de rodada `[2,6,11,19,21,23]`, o que vinculava o Sprint à
 * POSIÇÃO — e a posição muda quando o calendário muda. Foi exatamente o que
 * aconteceu: o calendário em uso tinha Sprint em Red Bull Ring, COTA, Interlagos
 * e Lusail em vez de Montreal, Silverstone, Zandvoort e Singapore.
 *
 * Aprovação do proprietário (Entrega 2): Shanghai, Miami, Montreal, Silverstone,
 * Zandvoort e Singapore.
 *
 * NUNCA use índice de array nem número de rodada para decidir Sprint.
 */
export const SPRINT_CIRCUIT_IDS_2026: readonly string[] = [
  'CIR-0002', // Shanghai International Circuit
  'CIR-0006', // Miami International Autodrome
  'CIR-0007', // Circuit Gilles-Villeneuve (Montreal)
  'CIR-0012', // Silverstone Circuit
  'CIR-0015', // Circuit Zandvoort
  'CIR-0018', // Marina Bay Street Circuit (Singapore)
]

/**
 * CALENDÁRIO 2026 APROVADO — lista EXPLÍCITA, na ordem oficial.
 *
 * ENTREGA-03 (01/12/2026): antes, o preset usava `activeCircuits.slice(0,24)`.
 * Isso é RECORTE — "os primeiros 24 do catálogo" — e o proprietário foi
 * explícito: não é isso que ele aprovou. A ordem do catálogo pode mudar e o
 * calendário mudaria junto, sem ninguém decidir.
 *
 * Esta lista é a ordem oficial de 2026, medida no calendário da carreira
 * HOMOLOG-01 (24 etapas, R1..R24). A partir daqui, mudar o catálogo não move
 * mais uma etapa sequer.
 */
export const CALENDAR_2026_ROUNDS: readonly string[] = [
  'CIR-0001', // R1  Albert Park — Austrália
  'CIR-0002', // R2  Shanghai — China (SPRINT)
  'CIR-0003', // R3  Suzuka — Japão
  'CIR-0004', // R4  Bahrain
  'CIR-0005', // R5  Jeddah — Arábia Saudita
  'CIR-0006', // R6  Miami — EUA (SPRINT)
  'CIR-0007', // R7  Gilles-Villeneuve — Canadá (SPRINT)
  'CIR-0008', // R8  Mônaco
  'CIR-0009', // R9  Barcelona — Espanha
  'CIR-0010', // R10 Madring
  'CIR-0011', // R11 Red Bull Ring — Áustria
  'CIR-0012', // R12 Silverstone — Reino Unido (SPRINT)
  'CIR-0013', // R13 Spa-Francorchamps — Bélgica
  'CIR-0014', // R14 Hungaroring — Hungria
  'CIR-0015', // R15 Zandvoort — Holanda (SPRINT)
  'CIR-0016', // R16 Monza — Itália
  'CIR-0017', // R17 Baku — Azerbaijão
  'CIR-0018', // R18 Marina Bay — Singapura (SPRINT)
  'CIR-0019', // R19 COTA — EUA
  'CIR-0020', // R20 Hermanos Rodríguez — México
  'CIR-0021', // R21 Interlagos — Brasil
  'CIR-0022', // R22 Las Vegas — EUA
  'CIR-0023', // R23 Lusail — Catar
  'CIR-0024', // R24 Yas Marina — Abu Dhabi
]

/**
 * ENTREGA-03: monta o calendário a partir de uma LISTA EXPLÍCITA de circuitos,
 * na ordem dada. É o que a Carreira Personalizada usa quando o jogador escolhe
 * etapa por etapa — quantidade, ordem e Sprints, cada um decidido.
 *
 * Circuito inexistente ou inativo é DESCARTADO (não entra "buraco"): o
 * resultado é sempre uma sequência 1..N válida.
 */
export function buildRoundsFromCircuitIds(
  circuitIds: readonly string[],
  sprintCircuitIds: readonly string[] = [],
): CalendarRoundConfig[] {
  const porId = new Map(activeCircuits.filter((c) => c.id).map((c) => [c.id, c]))
  const escolhidos = circuitIds
    .map((id) => porId.get(id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c))

  return escolhidos.map((circ, idx) => {
    const hasSprint = sprintCircuitIds.includes(circ.id)
    const format: WeekendFormatType = hasSprint ? 'SPRINT' : 'CONVENTIONAL'
    return {
      round: idx + 1,
      circuit_id: circ.id,
      track_name: circ.nome,
      country_code: circ.codigoPais,
      country_name: circ.pais,
      length_km: circ.extensaoKm,
      laps: circ.voltas,
      format,
      has_sprint: hasSprint,
      sessions: getWeekendSessions(format),
    }
  })
}

export function buildCanonicalPresetRounds(
  /** Opcional: lista explícita de circuitos COM Sprint. Vazio = o aprovado de 2026. */
  sprintCircuitIds: readonly string[] = SPRINT_CIRCUIT_IDS_2026,
  /**
   * Quantidade de etapas. Padrão 24 — o calendário aprovado de 2026.
   * A Carreira Personalizada informa o seu próprio número.
   */
  limit: number = 24,
): CalendarRoundConfig[] {
  // Seleção por IDENTIDADE do circuito. O `limit` existe porque o calendário
  // APROVADO de 2026 tem 24 etapas — o catálogo tem 41 ativos. Antes eu usava
  // TODOS os ativos, e a carreira nasceu com 41 etapas em vez de 24.
  //
  // O padrão 24 é a configuração da Carreira Rápida (decisão do dono). A
  // Carreira Personalizada passa o seu próprio número em `limit`.
  // ENTREGA-03: quando o limite é o padrão (24), usa a LISTA EXPLÍCITA aprovada
  // e não um recorte do catálogo. Para quantidade diferente (Carreira
  // Personalizada) o jogador escolhe os circuitos; aqui mantemos o
  // comportamento anterior só como fallback de conveniência.
  const porId = new Map(activeCircuits.filter((c) => c.id).map((c) => [c.id, c]))
  const circuitoPorId = (id: string) => porId.get(id)

  const chosenCircuits =
    limit === CALENDAR_2026_ROUNDS.length
      ? // ordem oficial de 2026, resolvida por ID; circuitos ausentes/inativos
        // são descartados SEM quebrar a ordem dos demais.
        CALENDAR_2026_ROUNDS.map((id) => circuitoPorId(id)).filter(
          (c): c is NonNullable<typeof c> => Boolean(c),
        )
      : activeCircuits.filter((c) => c.id).slice(0, limit)

  return chosenCircuits.map((circ, idx) => {
    const roundNumber = idx + 1
    const hasSprint = sprintCircuitIds.includes(circ.id)
    const format: WeekendFormatType = hasSprint ? 'SPRINT' : 'CONVENTIONAL'
    return {
      round: roundNumber,
      circuit_id: circ.id,
      track_name: circ.nome,
      country_code: circ.codigoPais,
      country_name: circ.pais,
      length_km: circ.extensaoKm,
      laps: circ.voltas,
      format,
      has_sprint: hasSprint,
      sessions: getWeekendSessions(format),
    }
  })
}

/**
 * Validador estrito de regras obrigatórias de calendário:
 * 1. Exatamente 24 etapas
 * 2. Sem circuitos duplicados
 * 3. Adelaide (CIR-0033) e Brasília (CIR-0041) estritamente proibidos
 * 4. Ordem sequencial de 1 a 24
 */
export interface CalendarValidationResult {
  valid: boolean
  errors: string[]
  warnings: string[]
}

export function validateCalendarConfiguration(
  rounds: CalendarRoundConfig[],
): CalendarValidationResult {
  const errors: string[] = []
  const warnings: string[] = []

  // ENTREGA-02: a obrigatoriedade de 24 etapas foi REMOVIDA.
  //
  // Antes: `if (rounds.length !== 24) errors.push(...)`. Isso impedia qualquer
  // calendário personalizado — o proprietário pediu explicitamente para eliminar
  // essa trava. As 24 etapas continuam sendo a configuração da Carreira Rápida
  // (ver SPRINT_CIRCUIT_IDS_2026 e o preset canônico), mas não mais uma
  // exigência do validador.
  //
  // O que permanece validado: pelo menos 1 etapa, sem circuito duplicado, sem
  // circuito inativo (Adelaide/Brasília), e sequência 1..N sem buraco.
  if (rounds.length < 1) {
    errors.push('O calendário deve possuir pelo menos uma etapa.')
  }

  // Sequência de rodadas precisa ser contígua de 1 a N, senão a numeração de
  // etapas e o histórico de resultados ficam ambíguos.
  const rodadas = rounds.map((r) => r.round).sort((a, b) => a - b)
  for (let i = 0; i < rodadas.length; i++) {
    if (rodadas[i] !== i + 1) {
      errors.push(
        `A numeração das etapas deve ser sequencial de 1 a ${rounds.length} (encontrado ${rodadas[i]} na posição ${i + 1}).`,
      )
      break
    }
  }

  const seenCircuits = new Set<string>()
  for (let i = 0; i < rounds.length; i++) {
    const r = rounds[i]
    if (r.circuit_id === 'CIR-0033' || r.circuit_id === 'CIR-0041') {
      errors.push(
        `Regra obrigatória violada: o circuito ${r.circuit_id} (${r.track_name}) é inativo e não pode fazer parte do campeonato.`,
      )
    }

    if (seenCircuits.has(r.circuit_id)) {
      errors.push(
        `Circuito duplicado detectado: ${r.track_name} (${r.circuit_id}) na etapa ${r.round}. Não são permitidos circuitos duplicados.`,
      )
    }
    seenCircuits.add(r.circuit_id)

    const circData = getCircuitById(r.circuit_id)
    if (!circData || !circData.active) {
      errors.push(`Circuito inválido ou inativo: ${r.circuit_id}.`)
    }
  }

  const sprintCount = rounds.filter((r) => r.has_sprint).length
  if (sprintCount === 0) {
    warnings.push('Nenhuma etapa com Corrida Sprint foi selecionada para esta temporada.')
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  }
}

export const officialCalendarService = {
  /**
   * Busca todos os calendários do banco
   */
  async listCalendars(filters?: {
    year?: number
    universe_type?: string
    status?: string
  }): Promise<OfficialCalendarRecord[]> {
    const filterParts: string[] = []
    if (filters?.year) filterParts.push(`year = ${filters.year}`)
    if (filters?.universe_type) filterParts.push(`universe_type = "${filters.universe_type}"`)
    if (filters?.status) filterParts.push(`status = "${filters.status}"`)

    return await pb.collection('official_calendars').getFullList<OfficialCalendarRecord>({
      filter: filterParts.join(' && '),
      sort: '-year,-version',
    })
  },

  /**
   * Obtém o calendário publicado aprovado para um ano e universo específico
   */
  async getPublishedCalendar(
    year: number,
    universeType: string,
  ): Promise<OfficialCalendarRecord | null> {
    try {
      const records = await pb
        .collection('official_calendars')
        .getFullList<OfficialCalendarRecord>({
          filter: `year = ${year} && universe_type = "${universeType}" && status = "PUBLISHED"`,
          sort: '-version',
        })
      if (records.length > 0) return records[0]

      // Fallback: busca qualquer publicado daquele ano independente do universo
      const fallbackYear = await pb
        .collection('official_calendars')
        .getFullList<OfficialCalendarRecord>({
          filter: `year = ${year} && status = "PUBLISHED"`,
          sort: '-version',
        })
      if (fallbackYear.length > 0) return fallbackYear[0]

      // Fallback: qualquer publicado recente
      const fallbackAny = await pb
        .collection('official_calendars')
        .getFullList<OfficialCalendarRecord>({
          filter: `status = "PUBLISHED"`,
          sort: '-year,-version',
        })
      return fallbackAny[0] || null
    } catch {
      return null
    }
  },

  /**
   * Salva como rascunho (cria ou atualiza versão de rascunho)
   */
  async saveDraft(params: {
    id?: string
    year: number
    universe_type: string
    name?: string
    rounds: CalendarRoundConfig[]
    notes?: string
  }): Promise<OfficialCalendarRecord> {
    const userId = pb.authStore.record?.id
    if (!userId) throw new Error('Não autenticado.')

    const sprintsCount = params.rounds.filter((r) => r.has_sprint).length
    const roundsCount = params.rounds.length

    if (params.id) {
      return await pb.collection('official_calendars').update<OfficialCalendarRecord>(params.id, {
        year: params.year,
        universe_type: params.universe_type,
        name: params.name || `Calendário ${params.year} (${params.universe_type})`,
        rounds_count: roundsCount,
        sprints_count: sprintsCount,
        rounds: params.rounds,
        notes: params.notes || '',
      })
    }

    // Calcula a próxima versão
    let nextVersion = 1
    try {
      const latest = await pb.collection('official_calendars').getFullList<OfficialCalendarRecord>({
        filter: `year = ${params.year} && universe_type = "${params.universe_type}"`,
        sort: '-version',
      })
      if (latest.length > 0) {
        nextVersion = latest[0].version + 1
      }
    } catch {
      nextVersion = 1
    }

    return await pb.collection('official_calendars').create<OfficialCalendarRecord>({
      year: params.year,
      universe_type: params.universe_type,
      version: nextVersion,
      status: 'DRAFT',
      name: params.name || `Calendário ${params.year} (${params.universe_type}) v${nextVersion}`,
      rounds_count: roundsCount,
      sprints_count: sprintsCount,
      rounds: params.rounds,
      notes: params.notes || '',
    })
  },

  /**
   * Publica o calendário oficial
   * - Valida os 24 circuitos, invariantes de Adelaide/Brasília e unicidade
   * - Arquiva calendários publicados anteriores para o mesmo ano/universo se existirem
   * - Marca como PUBLISHED com timestamp
   */
  async publishCalendar(calendarId: string): Promise<OfficialCalendarRecord> {
    const userId = pb.authStore.record?.id
    if (!userId) throw new Error('Não autenticado.')

    const target = await pb
      .collection('official_calendars')
      .getOne<OfficialCalendarRecord>(calendarId)
    const validation = validateCalendarConfiguration(target.rounds)
    if (!validation.valid) {
      throw new Error(`Falha na validação do calendário: ${validation.errors.join(' | ')}`)
    }

    // Arquivar publicados anteriores
    try {
      const previous = await pb
        .collection('official_calendars')
        .getFullList<OfficialCalendarRecord>({
          filter: `year = ${target.year} && universe_type = "${target.universe_type}" && status = "PUBLISHED" && id != "${calendarId}"`,
        })
      for (const p of previous) {
        await pb.collection('official_calendars').update(p.id, { status: 'ARCHIVED' })
      }
    } catch (err) {
      console.warn('Erro ao arquivar calendários anteriores:', err)
    }

    return await pb.collection('official_calendars').update<OfficialCalendarRecord>(calendarId, {
      status: 'PUBLISHED',
      published_at: new Date().toISOString(),
    })
  },

  /**
   * Cria snapshot congelado de calendário para salvar na carreira
   */
  createFrozenSnapshot(
    calendar:
      | OfficialCalendarRecord
      | { year: number; universe_type: string; rounds: CalendarRoundConfig[] },
  ): FrozenCalendarSnapshot {
    const rounds = calendar.rounds || []
    return {
      calendarId: 'id' in calendar ? calendar.id : undefined,
      year: calendar.year,
      universeType: calendar.universe_type,
      version: 'version' in calendar ? calendar.version : 1,
      roundsCount: rounds.length,
      sprintsCount: rounds.filter((r) => r.has_sprint).length,
      rounds: rounds.map((r, idx) => ({
        ...r,
        round: idx + 1,
        sessions: getWeekendSessions(r.format),
      })),
      frozenAt: new Date().toISOString(),
    }
  },
}
