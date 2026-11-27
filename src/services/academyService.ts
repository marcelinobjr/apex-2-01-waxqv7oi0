/**
 * APEX GP MANAGER 2.0 — ACADEMY-01A
 * Serviço canônico da Academia de Pilotos e resolvedor de capacidades.
 *
 * Conecta a estrutura canônica "Academia de Pilotos" (STR-009 / driver_academy)
 * ao módulo funcional de descoberta e gestão de jovens talentos.
 *
 * REGRAS MANDATÓRIAS:
 * 1. Consulta o nível efetivo da instalação da equipe (1 a 5).
 * 2. Um nível mais alto NUNCA concede menor capacidade sem regra explícita.
 * 3. Modificadores balanceáveis e auditáveis.
 * 4. Equipes humanas e IA utilizam rigorosamente o mesmo resolver.
 * 5. Potencial oculto (potential_max, development_rate) JAMAIS é revelado ao jogador.
 * 6. Nenhum treino fictício debita dinheiro ou altera atributos nesta etapa.
 * 7. Homologação canônica ACADEMY-01A verificada e consolidada.
 */

import { drivers, teams, type Driver } from '@/data/game'
import { findCanonicalDriver } from '@/data/game'
import {
  getRegisteredProceduralDriver,
  getAllRegisteredProceduralDrivers,
} from '@/services/rookieRegistry'
import { calculateDriverAgeAtDate } from '@/services/rookieQuotaService'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import type { GeneratedDriverCandidate } from '@/types/rookieGeneration'

export interface AcademyCapabilities {
  level: number
  maxLevel: number
  trainingSlots: number
  scoutingAccuracy: number // 0.0 a 1.0 (ex: 0.80 = 80%)
  trainingEfficiency: number // multiplicador (ex: 1.20 = +20%)
  developmentCapacity: number // máx de pilotos em formação simultânea
  trainingCostModifier: number // multiplicador de custo (ex: 0.90 = -10% custo)
  maintenanceAnnual: number // custo anual de manutenção da estrutura
  benefitsDescription: string[]
}

/** Tabela Canônica de Balanceamento por Nível da Academia */
export const ACADEMY_LEVEL_BALANCE: Record<number, AcademyCapabilities> = {
  1: {
    level: 1,
    maxLevel: 5,
    trainingSlots: 1,
    scoutingAccuracy: 0.6,
    trainingEfficiency: 1.0,
    developmentCapacity: 2,
    trainingCostModifier: 1.0,
    maintenanceAnnual: 0,
    benefitsDescription: [
      '1 vaga ativa de treino',
      'Capacidade para até 2 jovens vinculados',
      'Precisão de scouting básica (60%)',
      'Eficiência padrão de desenvolvimento',
    ],
  },
  2: {
    level: 2,
    maxLevel: 5,
    trainingSlots: 2,
    scoutingAccuracy: 0.7,
    trainingEfficiency: 1.1,
    developmentCapacity: 3,
    trainingCostModifier: 0.95,
    maintenanceAnnual: 500000,
    benefitsDescription: [
      '2 vagas simultâneas de treino',
      'Capacidade para até 3 jovens vinculados',
      'Precisão de scouting aprimorada (70%)',
      '+10% de eficiência em treinamentos técnicos',
      '-5% nos custos operacionais de formação',
    ],
  },
  3: {
    level: 3,
    maxLevel: 5,
    trainingSlots: 3,
    scoutingAccuracy: 0.8,
    trainingEfficiency: 1.2,
    developmentCapacity: 4,
    trainingCostModifier: 0.9,
    maintenanceAnnual: 1000000,
    benefitsDescription: [
      '3 vagas simultâneas de treino',
      'Capacidade para até 4 jovens vinculados',
      'Precisão de scouting avançada (80%)',
      '+20% de eficiência em treinamentos técnicos',
      '-10% nos custos operacionais de formação',
    ],
  },
  4: {
    level: 4,
    maxLevel: 5,
    trainingSlots: 4,
    scoutingAccuracy: 0.9,
    trainingEfficiency: 1.35,
    developmentCapacity: 5,
    trainingCostModifier: 0.85,
    maintenanceAnnual: 2000000,
    benefitsDescription: [
      '4 vagas simultâneas de treino',
      'Capacidade para até 5 jovens vinculados',
      'Precisão de scouting de elite (90%)',
      '+35% de eficiência em treinamentos técnicos',
      '-15% nos custos operacionais de formação',
    ],
  },
  5: {
    level: 5,
    maxLevel: 5,
    trainingSlots: 5,
    scoutingAccuracy: 1.0,
    trainingEfficiency: 1.5,
    developmentCapacity: 6,
    trainingCostModifier: 0.8,
    maintenanceAnnual: 3500000,
    benefitsDescription: [
      '5 vagas simultâneas de treino (centro completo)',
      'Capacidade para até 6 jovens vinculados',
      'Precisão de scouting total (100%)',
      '+50% de eficiência máxima em treinamentos',
      '-20% nos custos operacionais de formação',
    ],
  },
}

/**
 * Resolve o nível efetivo da Academia de Pilotos da equipe.
 * Prioridade:
 * 1. facilities_state do career_state (caso equipe humana gerenciada);
 * 2. facilities_state da equipe na carreira ou team.facilities.driverAcademy;
 * 3. Default canônico = 1 (clamp entre 1 e 5).
 */
export function resolveAcademyLevel(
  teamId: string,
  career?: CareerRecord | null,
  careerState?: CareerStateRecord | null,
): number {
  let level = 1

  // 1. Equipe do jogador com facilities_state ativo
  if (career && career.managed_team_id === teamId && careerState?.facilities_state) {
    const fac = careerState.facilities_state
    const raw = fac.driver_academy ?? fac.driverAcademy ?? fac.STR_009 ?? fac['STR-009']
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      level = Math.round(raw)
    }
  } else {
    // 2. Equipe de IA ou catálogo base
    const teamObj = teams.find((t) => t.id === teamId)
    if (teamObj?.facilities?.driverAcademy) {
      level = teamObj.facilities.driverAcademy
    }
  }

  // Garantir limites 1 a 5
  if (level < 1) level = 1
  if (level > 5) level = 5
  return level
}

/**
 * Resolvedor Canônico de Capacidades da Academia.
 * Assinatura canônica: resolveAcademyCapabilities(teamId, careerState, options?)
 */
export function resolveAcademyCapabilities(
  teamId: string,
  careerState?: CareerStateRecord | null,
  options?: {
    career?: CareerRecord | null
    customLevel?: number
  },
): AcademyCapabilities {
  const level =
    options?.customLevel !== undefined
      ? Math.max(1, Math.min(5, Math.round(options.customLevel)))
      : resolveAcademyLevel(teamId, options?.career, careerState)

  const balance = ACADEMY_LEVEL_BALANCE[level] || ACADEMY_LEVEL_BALANCE[1]

  return {
    ...balance,
    level,
  }
}

export interface AcademyDriverItem {
  id: string
  name: string
  age: number | null
  nationality: string
  countryCode?: string
  portraitUrl: string
  overall: number
  contractRole: 'ACADEMY' | 'RESERVE' | 'PRIMARY' | 'FREE_AGENT'
  contractStatus: string
  teamId?: string
  teamName?: string
  accumulatedDevelopment: number
  trainingHistory: Array<{
    date: string
    programName: string
    category: string
    status: 'COMPLETED' | 'IN_PROGRESS'
  }>
  fiaLicensing: {
    superlicencePoints: number
    freePracticeEligible: boolean
    superlicenceApproved: boolean
    requirementsMet: string[]
    pendingRequirements: string[]
  }
  isProcedural: boolean
  isPendingResolution?: boolean
  resolutionDiagnostic?: string
  feederTier?: 'F3' | 'F2' | 'GRADUATED' | 'NONE'
  feederPosition?: number
  feederPoints?: number
}

export interface RadarFilterOptions {
  ageMin?: number
  ageMax?: number
  nationality?: string
  overallMin?: number
  overallMax?: number
  statusFilter?: 'ALL' | 'FREE_AGENT' | 'CONTRACTED'
  feederFilter?: 'ALL' | 'F3' | 'F2' | 'GRADUATED'
  searchQuery?: string
}

/**
 * Retorna os pilotos elegíveis para o Radar de Talentos da Academia:
 * - Todos os pilotos menores de 18 anos (< 18);
 * - Pilotos entre 18 e 22 anos elegíveis para programas de formação e desenvolvimento;
 * - Busca no catálogo de 188 pilotos canônicos + pilotos procedurais (generatedRookies).
 * - Proteção estrita: NUNCA inclui potential_max ou development_rate nos objetos retornados.
 */
export function getRadarTalents(
  career: CareerRecord | null,
  careerState: CareerStateRecord | null,
  currentYear: number = 2026,
  filters?: RadarFilterOptions,
  /**
   * RADAR-DEDUPE-01 (12/11/2026): mapa `driverId -> teamName` com os contratos
   * reais da carreira (todos os times, não só o do jogador). Sem ele o Radar
   * rotulava como "Livre no mercado" qualquer piloto que não fosse
   * driver1/driver2/reserveDriver DO JOGADOR — caso Bortoleto e Rafaela, que
   * têm equipe. Opcional para não quebrar chamadas antigas: sem o mapa, o
   * comportamento de status continua o anterior.
   */
  contractsByDriver?: Record<string, { teamName: string; role?: string }> | null,
): AcademyDriverItem[] {
  const refDate = `${currentYear}-06-01`

  // 1. Obter pilotos procedurais persistidos na carreira
  const proceduralList: Driver[] = []
  if (careerState?.contracts_ledger?.generatedRookies) {
    for (const r of careerState.contracts_ledger.generatedRookies) {
      proceduralList.push(r)
    }
  }
  // Também resgatar do registro de novatos em memória se houver
  const inMemoryProcedurals = getAllRegisteredProceduralDrivers()
  for (const imp of inMemoryProcedurals) {
    if (!proceduralList.some((p) => p.id === imp.id)) {
      proceduralList.push(imp)
    }
  }

  // 2. Unificar catálogo estático (188) + procedurais
  // RADAR-DEDUPE-01: deduplicar por id canônico. O proceduralList só se
  // deduplicava contra ele mesmo — um novato gerado com id igual ao de um
  // piloto do catálogo (ex.: pil_0003 / Kimi Antonelli) aparecia DUAS vezes no
  // Radar. Mesma classe de colisão que as migrações 0091/0092 limparam no dado;
  // agora o código também se protege, para a próxima safra não duplicar.
  const unifiedPool: Array<{ driver: Driver; isProcedural: boolean }> = []
  const seenPoolIds = new Set<string>()
  // RADAR-DEDUPE-01: além do id, deduplicar por IDENTIDADE (nome + nascimento).
  // A colisão real que o usuário viu (Antonelli duas vezes) pode vir de uma
  // safra procedural que gerou o MESMO piloto com id diferente — só o id não
  // pega esse caso. O catálogo tem precedência, então o procedural homônimo cai.
  const identityKey = (d: Driver): string => {
    const nome = (d.nome || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    const nasc = (d as unknown as { dataNascimento?: string }).dataNascimento || ''
    return `${nome}|${nasc}`
  }
  const seenPoolIdentity = new Set<string>()
  for (const d of drivers) {
    const cid = findCanonicalDriver(d.id)?.id || d.id
    const ident = identityKey(d)
    if (seenPoolIds.has(cid) || seenPoolIdentity.has(ident)) continue
    seenPoolIds.add(cid)
    seenPoolIdentity.add(ident)
    unifiedPool.push({ driver: d, isProcedural: false })
  }
  for (const d of proceduralList) {
    const cid = findCanonicalDriver(d.id)?.id || d.id
    const ident = identityKey(d)
    if (seenPoolIds.has(cid) || seenPoolIdentity.has(ident)) continue
    seenPoolIds.add(cid)
    seenPoolIdentity.add(ident)
    unifiedPool.push({ driver: d, isProcedural: true })
  }

  const items: AcademyDriverItem[] = []

  for (const { driver: d, isProcedural } of unifiedPool) {
    // Resolver via canônico findCanonicalDriver para garantia de atributos
    const canon = findCanonicalDriver(d.id) || d
    const age = calculateDriverAgeAtDate(canon.dataNascimento, refDate)

    // Critério do Radar: menores de 18 anos (< 18) OU jovens entre 18 e 22 anos
    const isYouth = age !== null && (age < 18 || (age >= 18 && age <= 22))

    if (!isYouth) continue

    // Determinar se tem contrato ativo na carreira
    const isTitularD1 = careerState?.contracts_ledger?.driver1?.driverId === canon.id
    const isTitularD2 = careerState?.contracts_ledger?.driver2?.driverId === canon.id
    const isReserve = careerState?.contracts_ledger?.reserveDriver?.driverId === canon.id

    // Verificar se já possui vínculo ativo com a Academia
    const rawAcadList = (careerState?.contracts_ledger as unknown as Record<string, unknown>)
      ?.academyDrivers
    const acadList = (Array.isArray(rawAcadList) ? rawAcadList : []) as Array<{
      driverId?: string
      id?: string
      teamId?: string
      status?: string
    }>
    const isAcademyLinked = acadList.some((item) => {
      const itId = item.driverId || item.id
      const canonItId = findCanonicalDriver(itId || '')?.id || itId
      return canonItId === canon.id && (item.status === undefined || item.status === 'ACTIVE')
    })

    let contractRole: AcademyDriverItem['contractRole'] = 'FREE_AGENT'
    let contractStatus = 'Livre no mercado'

    if (isAcademyLinked) {
      contractRole = 'ACADEMY'
      contractStatus = 'Academia'
    } else if (isTitularD1 || isTitularD2) {
      contractRole = 'PRIMARY'
      contractStatus = 'Titular F1'
    } else if (isReserve) {
      contractRole = 'RESERVE'
      contractStatus = 'Piloto Reserva'
    }

    // RADAR-DEDUPE-01: contrato real em qualquer equipe da carreira. Só é
    // aplicado quando o piloto ainda não foi classificado pelas regras acima
    // (que enxergam apenas a equipe do jogador).
    if (contractRole === 'FREE_AGENT' && contractsByDriver) {
      const real = contractsByDriver[canon.id]
      if (real) {
        contractRole = 'PRIMARY'
        contractStatus = real.teamName ? `Contratado — ${real.teamName}` : 'Contratado'
      }
    }

    // Licenciamento FIA
    const fpEligible = age !== null && age <= 22 && !isTitularD1 && !isTitularD2
    const slApproved = (age !== null && age >= 18 && canon.overall >= 80) || false

    const portrait =
      (canon as unknown as { foto?: string; imagem?: string }).foto || canon.imagem || ''

    // Resolver status e posição na Categoria de Base (Feeder)
    const feederState = careerState?.contracts_ledger?.feederState
    let feederTier: AcademyDriverItem['feederTier'] = 'NONE'
    let feederPosition: number | undefined
    let feederPoints: number | undefined

    if (feederState) {
      const f2Stand = feederState.tiers?.F2?.standings?.find((s) => s.driverId === canon.id)
      const f3Stand = feederState.tiers?.F3?.standings?.find((s) => s.driverId === canon.id)
      if (f2Stand) {
        feederTier = 'F2'
        feederPosition = f2Stand.position
        feederPoints = f2Stand.points
      } else if (f3Stand) {
        feederTier = 'F3'
        feederPosition = f3Stand.position
        feederPoints = f3Stand.points
      } else if (feederState.graduatedDriverIds?.includes(canon.id)) {
        feederTier = 'GRADUATED'
      } else if (feederState.tiers?.F2?.gridDriverIds?.includes(canon.id)) {
        feederTier = 'F2'
      } else if (feederState.tiers?.F3?.gridDriverIds?.includes(canon.id)) {
        feederTier = 'F3'
      }
    }

    const item: AcademyDriverItem = {
      id: canon.id,
      name: canon.nome,
      age,
      nationality: canon.pais || 'Internacional',
      countryCode: canon.codigoPais,
      portraitUrl: portrait,
      overall: canon.overall,
      contractRole,
      contractStatus,
      accumulatedDevelopment: 0,
      trainingHistory: [],
      fiaLicensing: {
        superlicencePoints: Math.min(40, Math.round((canon.overall / 100) * 35)),
        freePracticeEligible: fpEligible,
        superlicenceApproved: slApproved,
        requirementsMet: [
          age !== null && age >= 16 ? 'Idade mínima regulamentar (≥ 16 anos)' : '',
          fpEligible ? 'Elegível para Treinos Livres oficiais (≤ 22 anos)' : '',
        ].filter(Boolean),
        pendingRequirements: [
          !slApproved ? 'Acúmulo de 40 pontos na Superlicença FIA' : '',
          age !== null && age < 18 ? 'Idade mínima para Superlicença (18 anos)' : '',
        ].filter(Boolean),
      },
      isProcedural,
      feederTier,
      feederPosition,
      feederPoints,
    }

    // Filtros
    if (filters) {
      if (filters.ageMin !== undefined && (age === null || age < filters.ageMin)) continue
      if (filters.ageMax !== undefined && (age === null || age > filters.ageMax)) continue
      if (filters.overallMin !== undefined && canon.overall < filters.overallMin) continue
      if (filters.overallMax !== undefined && canon.overall > filters.overallMax) continue
      if (
        filters.nationality &&
        filters.nationality !== 'ALL' &&
        canon.pais !== filters.nationality
      ) {
        continue
      }
      if (filters.statusFilter && filters.statusFilter !== 'ALL') {
        if (filters.statusFilter === 'FREE_AGENT' && contractRole !== 'FREE_AGENT') continue
        if (filters.statusFilter === 'CONTRACTED' && contractRole === 'FREE_AGENT') continue
      }
      if (filters.feederFilter && filters.feederFilter !== 'ALL') {
        if (filters.feederFilter === 'F3' && feederTier !== 'F3') continue
        if (filters.feederFilter === 'F2' && feederTier !== 'F2') continue
        if (filters.feederFilter === 'GRADUATED' && feederTier !== 'GRADUATED') continue
      }
      if (filters.searchQuery) {
        const q = filters.searchQuery.toLowerCase().trim()
        const matchName = canon.nome.toLowerCase().includes(q)
        const matchNat = (canon.pais || '').toLowerCase().includes(q)
        if (!matchName && !matchNat) continue
      }
    }

    items.push(item)
  }

  // Ordenar por idade crescente, depois overall decrescente
  items.sort((a, b) => {
    if (a.age !== null && b.age !== null && a.age !== b.age) {
      return a.age - b.age
    }
    return b.overall - a.overall
  })

  return items
}

/**
 * Retorna os pilotos vinculados à Academia da equipe.
 * Nesta fase:
 * - Lê vínculos efetivos em `contracts_ledger.academyDrivers` (se persistido);
 * - Lê contratos com role 'ACADEMY' em `driver_contracts` ativos;
 * - Um piloto apenas observado no Radar NÃO aparece nesta lista.
 */
export function getMyAcademyDrivers(
  teamId: string,
  careerState: CareerStateRecord | null,
  currentYear: number = 2026,
): AcademyDriverItem[] {
  if (!careerState) return []

  // Extrair pilotos da academia a partir do contracts_ledger estendido
  const rawAcademy = (careerState.contracts_ledger as unknown as Record<string, unknown>)
    ?.academyDrivers
  const academyEntries = (Array.isArray(rawAcademy) ? rawAcademy : []) as Array<{
    driverId?: string
    id?: string
    accumulatedDevelopment?: number
    trainingHistory?: AcademyDriverItem['trainingHistory']
    superlicencePoints?: number
  }>

  const list: AcademyDriverItem[] = []
  const refDate = `${currentYear}-06-01`

  for (const entry of academyEntries) {
    const driverId = entry.driverId || entry.id
    if (!driverId) continue
    const entryStatus = (entry as { status?: string }).status
    // Filtro ativo: se status foi definido e não é ACTIVE, não listar como piloto ativo
    if (entryStatus && entryStatus !== 'ACTIVE') continue

    const entrySnapshot = (entry as { driverSnapshot?: Driver }).driverSnapshot
    const resolvedCanon = findCanonicalDriver(driverId) || getRegisteredProceduralDriver(driverId)

    // Se encontramos no catálogo ou registro síncrono, usamos a identidade canônica
    // Se não encontramos, usamos o driverSnapshot persistido no ledger como fallback de APRESENTAÇÃO (ACADEMY-ROSTER-CLEANUP-01)
    const isUsingSnapshotFallback = !resolvedCanon && !!entrySnapshot
    const isUnresolvedMissing = !resolvedCanon && !entrySnapshot

    const effectiveDriver: Partial<Driver> = resolvedCanon ||
      entrySnapshot || {
        id: driverId,
        nome: `Piloto (${driverId})`,
        pais: 'Internacional',
        codigoPais: 'INT',
        overall: 65,
      }

    const birthDate = effectiveDriver.dataNascimento
    const age = birthDate ? calculateDriverAgeAtDate(birthDate, refDate) : null
    const fpEligible = age !== null && age <= 22
    const currentOverall = effectiveDriver.overall ?? 65
    const slApproved = (age !== null && age >= 18 && currentOverall >= 80) || false
    const portrait =
      (effectiveDriver as unknown as { foto?: string; imagem?: string }).foto ||
      effectiveDriver.imagem ||
      ''

    const contractStatus = isUnresolvedMissing
      ? 'Em regularização (identidade pendente)'
      : isUsingSnapshotFallback
        ? 'Contrato de Formação Ativo (Snapshot)'
        : 'Contrato de Formação Ativo'

    list.push({
      id: effectiveDriver.id || driverId,
      name: effectiveDriver.nome || `Piloto (${driverId})`,
      age,
      nationality: effectiveDriver.pais || 'Internacional',
      countryCode: effectiveDriver.codigoPais,
      portraitUrl: portrait,
      overall: currentOverall,
      contractRole: 'ACADEMY',
      contractStatus,
      teamId,
      accumulatedDevelopment: entry.accumulatedDevelopment || 0,
      trainingHistory: entry.trainingHistory || [],
      fiaLicensing: {
        superlicencePoints:
          entry.superlicencePoints || Math.min(40, Math.round((currentOverall / 100) * 35)),
        freePracticeEligible: fpEligible,
        superlicenceApproved: slApproved,
        requirementsMet: [
          'Vínculo formal com Academia homologado',
          fpEligible ? 'Autorização para Treinos Livres FP1 concedida' : '',
        ].filter(Boolean),
        pendingRequirements: [!slApproved ? '40 pontos de Superlicença FIA pendentes' : ''].filter(
          Boolean,
        ),
      },
      isProcedural: (effectiveDriver.id || driverId).startsWith('gen_'),
      isPendingResolution: isUnresolvedMissing,
      resolutionDiagnostic: isUnresolvedMissing
        ? `Identidade ${driverId} não resolvida no catálogo e sem snapshot salvo no ledger.`
        : undefined,
    })
  }

  return list
}

/**
 * Resumo Geral da Academia para o painel principal
 */
export interface AcademyOverviewSummary {
  teamId: string
  teamName: string
  capabilities: AcademyCapabilities
  totalCapacity: number
  occupiedSlots: number
  availableSlots: number
  driversCount: number
  formationBudgetEstimatedUsd: number
  operationalStatus: 'OPERACIONAL' | 'EM_OBRAS' | 'BLOQUEADA'
}

export function getAcademyOverview(
  teamId: string,
  career: CareerRecord | null,
  careerState: CareerStateRecord | null,
): AcademyOverviewSummary {
  const capabilities = resolveAcademyCapabilities(teamId, careerState, { career })
  const teamObj = teams.find((t) => t.id === teamId)
  const teamName = teamObj?.nome || teamId

  const myAcademy = getMyAcademyDrivers(teamId, careerState, career?.current_year || 2026)
  const occupiedSlots = myAcademy.length
  const totalCapacity = capabilities.developmentCapacity
  const availableSlots = Math.max(0, totalCapacity - occupiedSlots)

  return {
    teamId,
    teamName,
    capabilities,
    totalCapacity,
    occupiedSlots,
    availableSlots,
    driversCount: occupiedSlots,
    formationBudgetEstimatedUsd: Math.round(500000 * capabilities.trainingCostModifier),
    operationalStatus: 'OPERACIONAL',
  }
}
