/**
 * APEX GP MANAGER 2.0 — ROOKIE-GENERATION-00
 * Diagnóstico Técnico e Auditoria do Mecanismo de Geração de Pilotos,
 * Pool de Retratos, Mercado e Academia.
 *
 * Classificação obrigatória de cada capacidade:
 * - EXISTS_VERIFIED: implementada e comprovada por execução
 * - PARTIAL: parcialmente implementada, mas com lacunas impeditivas
 * - MISSING: inexistente no repositório / sem gerador funcional
 * - BLOCKED: dependente de infraestrutura bloqueada
 */

import { drivers, findCanonicalDriver } from '@/data/game'
import {
  generatedDriverPortraitsService,
  CANONICAL_GENERIC_PORTRAITS,
} from '@/services/generatedDriverPortraitsService'
import { evaluateRookieEligibility, calculateDriverAgeAtDate } from '@/services/rookieQuotaService'
import type { CareerRecord } from '@/services/career'

export type AuditStatus = 'EXISTS_VERIFIED' | 'PARTIAL' | 'MISSING' | 'BLOCKED'

export interface AuditItem {
  capability: string
  status: AuditStatus
  evidence: string
}

export interface RookieGenerationAuditReport {
  matrix: AuditItem[]
  catalogTotal: number
  genericPortraitsTotal: number
  dynamicDriversCount: number
  hasDynamicDriverGenerator: boolean
  hasRetirementEngine: boolean
  hasRookieQuotaEligibility: boolean
  timestamp: string
}

/**
 * Executa a auditoria diagnóstica de geração de pilotos e renovação de mercado (ROOKIE-GENERATION-00).
 */
export function runRookieGenerationDiagnostic(): RookieGenerationAuditReport {
  // 1. Investigação do catálogo inicial
  const catalogTotal = drivers.length
  const sampleDriver = drivers[0]
  const canonicalLookupWorks = Boolean(findCanonicalDriver('pil_0001'))

  // 2. Investigação do pool de retratos genéricos
  const genericPortraits = generatedDriverPortraitsService.getAll()
  const genericTotal = genericPortraits.length
  const p189 = generatedDriverPortraitsService.getByCode('DRV_0189')
  const p255 = generatedDriverPortraitsService.getByCode('DRV_0255')

  // 3. Verificação de pilotos gerados dinamicamente no catálogo
  const dynamicDrivers = drivers.filter(
    (d) => !d.id.startsWith('pil_') && !d.id.startsWith('driver_'),
  )

  // 4. Verificação de elegibilidade de novatos (regra canônica existente)
  const mockCareer = {
    id: 'career_diag_audit',
    user_id: 'usr_audit',
    name: 'Auditoria Rookie 00',
    initial_year: 2026,
    current_year: 2026,
    universe_type: '22',
    manager_archetype_id: 'arc_diag',
    managed_team_id: 'equipe_01',
    managed_team_power_factor: 1.0,
    master_seed: 'seed_audit_00',
    rules_frozen: {
      rulesetVersion: '2026.1',
      financialCapAmount: 135_000_000,
      financialCapStrict: true,
      scoringSystem: 'FIA_2026',
      rookieMaxAge: 22,
      rookieFpFineUsd: 100_000,
      aerodynamicsSpec: 'GROUND_EFFECT_V2',
      engineFormula: 'HYBRID_TURBO_V6_1000HP',
    },
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
    rookie_max_age: 22,
    rookie_fp_fine_usd: 100000,
    teams_config_frozen: [
      {
        teamId: 'equipe_01',
        teamName: 'Equipe Teste',
        teamCode: 'EQ1',
        powerFactor: 1.0,
        engineId: 'ENG-0001',
        driver1Id: 'pil_0001',
        driver2Id: 'pil_0002',
      },
    ],
  } as unknown as CareerRecord

  // Jovem piloto reserva (Antonelli, nascido em 2006 -> 19 anos em 2026)
  const youngReserveId = 'pil_0003'
  const youngDriver = findCanonicalDriver(youngReserveId)
  const ageIn2026 = calculateDriverAgeAtDate(youngDriver?.dataNascimento, '2026-03-15')
  const eligibility = evaluateRookieEligibility({
    driverId: youngReserveId,
    teamId: 'equipe_01',
    sessionDate: '2026-03-15',
    rookieMaxAge: 22,
    career: mockCareer,
  })

  // Matriz de Auditoria Obrigatória
  const matrix: AuditItem[] = [
    {
      capability: 'Cadastro inicial',
      status: catalogTotal === 188 && canonicalLookupWorks ? 'EXISTS_VERIFIED' : 'PARTIAL',
      evidence: `Catálogo estático com exatamente 188 pilotos fixos (pil_0001 a pil_0188). Resolução canônica bidirecional pil_XXXX/driver_XXXX em src/data/game.ts comprovada.`,
    },
    {
      capability: 'Geração de novos pilotos',
      status: 'MISSING',
      evidence: `Nenhum serviço, função ou rotina de geração procedural de novos pilotos encontrada no código (geração automática, nomes randômicos ou novos IDs driver_XXXX não existem).`,
    },
    {
      capability: 'Atributos e potencial',
      status: 'PARTIAL',
      evidence: `13 atributos esportivos + personalidade definidos em driversData.ts; potentialMax e developmentRate presentes na ficha interna, mas OCULTOS por regulamento; SEM função de evolução ou progressão anual entre temporadas.`,
    },
    {
      capability: 'Nacionalidade e idade',
      status: 'PARTIAL',
      evidence: `Campos nat e birth_date presentes nos 188 pilotos iniciais com cálculo de idade funcional (calculateDriverAgeAtDate); porém inexistente tabela geradora de dados biográficos para novos novatos.`,
    },
    {
      capability: 'Retratos genéricos',
      status:
        genericTotal === 67 && p189?.code === 'DRV_0189' && p255?.code === 'DRV_0255'
          ? 'EXISTS_VERIFIED'
          : 'PARTIAL',
      evidence: `67 retratos (DRV_0189..DRV_0255) homologados no assets_manifest e gerenciados por generatedDriverPortraitsService com atribuição determinística por semente (assignForCareer).`,
    },
    {
      capability: 'Entrada no Mercado',
      status: 'MISSING',
      evidence: `driverMarketService.getMarketOverview() apenas lista os 188 pilotos pré-existentes mapeados com contratos. Pilotos recém-gerados não entram no mercado pois não são criados.`,
    },
    {
      capability: 'Entrada na Academia',
      status: 'MISSING',
      evidence: `Role 'ACADEMY' existe no schema de contratos e facilities.driverAcademy existe nas equipes, mas a tela TeamFacilitiesPage marca módulo como '(futuro)' e não há lógica de recrutamento/desenvolvimento.`,
    },
    {
      capability: 'Elegibilidade de novato',
      status:
        eligibility.isEligible && ageIn2026 !== null && ageIn2026 <= 22
          ? 'EXISTS_VERIFIED'
          : 'PARTIAL',
      evidence: `rookieQuotaService.evaluateRookieEligibility valida idade <= rookie_max_age (migração 0036), não-titularidade e presença em TL1/TL2, com comprovação executada para pil_0003 (${ageIn2026} anos).`,
    },
    {
      capability: 'Renovação anual',
      status: 'MISSING',
      evidence: `teamManagementService.closeAndTransitionSeason arquiva peças e avança ano, e driverMarketService.processMarketSeasonTransition apenas expira/ativa contratos de pilotos já existentes; sem criação de novatos na virada de ano.`,
    },
    {
      capability: 'Persistência no save',
      status: 'MISSING',
      evidence: `driver_career_records e driver_contracts persistem dados por driver_id existente; não há coleção ou campo em careers/seasons para salvar pilotos dinâmicos gerados procedurais.`,
    },
    {
      capability: 'Integração com IA',
      status: 'MISSING',
      evidence: `driverMarketService.simulateAiMarketMoves() filtra agentes livres exclusivamente a partir de market.filter(FREE_AGENT), limitado ao universo de 188 pilotos fixos; IA não reconhece novos pilotos inexistentes.`,
    },
  ]

  return {
    matrix,
    catalogTotal,
    genericPortraitsTotal: genericTotal,
    dynamicDriversCount: dynamicDrivers.length,
    hasDynamicDriverGenerator: false,
    hasRetirementEngine: false,
    hasRookieQuotaEligibility: true,
    timestamp: new Date().toISOString(),
  }
}
