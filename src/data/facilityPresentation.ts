// src/data/facilityPresentation.ts
// APEX GP Manager 2.0 — camada de APRESENTAÇÃO da tela Instalações da Equipe.
//
// Nenhuma regra nova aqui: todos os números vêm das fontes existentes do jogo —
//   • pocketbase/hooks/facility_pipeline.js (tabela MAINTENANCE, fórmulas do Pit-Stop)
//   • src/services/simulatorService.ts (SIMULATOR_LEVELS, GP_PREP_MAX_GAIN_S)
//   • src/services/academyService.ts (ACADEMY_LEVEL_BALANCE)
//   • campos já enviados por GET /backend/v1/facilities/state (FacilityInfo)
// Os espelhos locais existem apenas para a UI comparar "nível atual → próximo"
// sem inventar valores; a fonte canônica continua sendo o servidor.

import type { FacilityInfo } from '@/services/rdService'
import { GP_PREP_MAX_GAIN_S, SIMULATOR_LEVELS } from '@/services/simulatorService'
import { ACADEMY_LEVEL_BALANCE } from '@/services/academyService'

/** Espelho da tabela MAINTENANCE de pocketbase/hooks/facility_pipeline.js.
 *  A Academia usa os mesmos valores em ACADEMY_LEVEL_BALANCE[*].maintenanceAnnual. */
export const FACILITY_MAINTENANCE_BY_LEVEL: Record<number, number> = {
  1: 0,
  2: 500_000,
  3: 1_000_000,
  4: 2_000_000,
  5: 3_500_000,
}

/** Espelho da fórmula errPct = 3 + (5 − nível) × 3,5 de pitStopEffectText
 *  (facility_pipeline.js) — mesma fonte declarada do Race Engine. */
export function pitStopErrorChancePct(level: number): number {
  const lv = Math.max(1, Math.min(5, Math.round(Number(level) || 3)))
  return 3 + (5 - lv) * 3.5
}

/** Espelho da faixa de tempo da equipe de boxes de pitStopEffectText
 *  (facility_pipeline.js / raceInteractiveEngine.computeVariableCrewTime). */
export function pitStopCrewTimeRangeS(level: number): { min: number; max: number } {
  const lv = Math.max(1, Math.min(5, Math.round(Number(level) || 3)))
  const base = 2.05 + (5 - lv) * 0.22
  return {
    min: Math.round(Math.max(1.4, base - 0.35) * 100) / 100,
    max: Math.round((base + 0.35) * 100) / 100,
  }
}

/** US$ 25.000.000 → "US$ 25,0M" (pt-BR). */
export function formatUsdM(value: number): string {
  return `US$ ${(value / 1e6).toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}M`
}

function fmtPct(v: number): string {
  return `${String(Number(v.toFixed(1))).replace('.', ',')}%`
}

function fmtS(v: number): string {
  return `${v.toFixed(2)}s`
}

/** Papel da instalação em uma frase — substitui o identificador interno do cartão. */
export const FACILITY_ROLE_SUBTITLES: Record<string, string> = {
  design_center: 'Projetos de P&D mais precisos e seguros.',
  cfd_cluster: 'Pesquisa aerodinâmica em maior escala.',
  wind_tunnel: 'Ensaios de aerodinâmica e pneus.',
  industrial_structure: 'Logística e fluxo da produção.',
  factory: 'Capacidade e qualidade da produção de peças.',
  operations_center: 'Prazos e planejamento dos projetos.',
  pit_stop_center: 'Velocidade e confiabilidade nos boxes.',
  simulator: 'Preparação dos pilotos para o GP.',
  driver_academy: 'Formação de jovens pilotos e scouting de talentos.',
}

export interface FacilityMetric {
  label: string
  value: string
}

export interface FacilityCurrentView {
  metrics: FacilityMetric[]
  benefits: string[]
}

/** Benefícios do nível ATUAL — só funcionalidades disponíveis hoje no jogo. */
export function buildCurrentView(f: FacilityInfo): FacilityCurrentView {
  const plural = f.level > 1 ? 's' : ''
  switch (f.code) {
    case 'design_center':
      return {
        metrics: [],
        benefits: ['Projetos mais precisos', 'Menor risco de falha nos resultados'],
      }
    case 'cfd_cluster':
      return {
        metrics: [],
        benefits: [
          `${f.level} ${f.level > 1 ? 'projetos' : 'projeto'} de pesquisa aerodinâmica em simultâneo`,
        ],
      }
    case 'wind_tunnel':
      return {
        metrics: [],
        benefits: [
          `${f.level} ${plural}ensaio${plural} simultâneo${plural} de aerodinâmica e pneus`,
          'Notas de resultado melhores nas pesquisas',
        ],
      }
    case 'industrial_structure':
      return {
        metrics: [],
        benefits: [
          `${f.level} ${plural}fabricação${plural} simultânea${plural} na linha`,
          'Logística e fornecimento organizados',
        ],
      }
    case 'factory':
      return {
        metrics: [],
        benefits: [
          `${f.level} ${f.level > 1 ? 'peças' : 'peça'} em produção simultânea`,
          'Melhor condição inicial das peças',
        ],
      }
    case 'operations_center':
      return {
        metrics: [],
        benefits: ['Prazos menores nos novos projetos', 'Planejamento do desenvolvimento'],
      }
    case 'pit_stop_center': {
      // Números do servidor (effectDetail) quando presentes; espelho local só como fallback.
      const d = f.effectDetail
      const range = d
        ? { min: d.crewTimeMinS, max: d.crewTimeMaxS }
        : pitStopCrewTimeRangeS(f.level)
      return {
        metrics: [
          { label: 'Troca', value: `${fmtS(range.min)}–${fmtS(range.max)}` },
          {
            label: 'Risco de falha',
            value: fmtPct(d ? d.errorChancePct : pitStopErrorChancePct(f.level)),
          },
        ],
        benefits: ['Coordenação de double stack nas corridas'],
      }
    }
    case 'simulator': {
      const spec = SIMULATOR_LEVELS[f.level]
      return {
        metrics: spec
          ? [
              { label: 'Treinamento', value: `${spec.hoursPerGp} h/GP` },
              { label: 'Fidelidade', value: `${Math.round(spec.fidelity * 100)}%` },
              {
                label: 'Precisão do feedback',
                value: `+${Math.round(spec.feedbackAccuracyBonus * 100)} p.p.`,
              },
            ]
          : [],
        benefits: ['Preparação para o GP (treino ativo)'],
      }
    }
    case 'driver_academy': {
      const cap = ACADEMY_LEVEL_BALANCE[f.level]
      return { metrics: [], benefits: cap ? cap.benefitsDescription.slice(0, 3) : [] }
    }
    default:
      return { metrics: [], benefits: ['Melhorias de capacidade e resultado'] }
  }
}

export interface NextLevelView {
  headline: string
  items: string[]
  /** Manutenção anual após a conclusão da obra (null quando a fonte não traz o valor). */
  maintenanceAnnualAfter: number | null
}

/** Comparação "nível atual → próximo nível" usando SOMENTE as fontes existentes. */
export function buildNextLevelView(f: FacilityInfo): NextLevelView | null {
  if (f.atMax || f.level >= 5) return null
  const nextLevel = f.level + 1
  const maintenanceAfter = FACILITY_MAINTENANCE_BY_LEVEL[nextLevel] ?? null

  switch (f.code) {
    case 'pit_stop_center': {
      // Nível atual: números do servidor (effectDetail); próximo nível: fórmula declarada.
      const d = f.effectDetail
      const curErr = fmtPct(d ? d.errorChancePct : pitStopErrorChancePct(f.level))
      const nextErr = fmtPct(pitStopErrorChancePct(nextLevel))
      const curRange = d
        ? { min: d.crewTimeMinS, max: d.crewTimeMaxS }
        : pitStopCrewTimeRangeS(f.level)
      const nextRange = pitStopCrewTimeRangeS(nextLevel)
      const ds = d
        ? ` Atraso do double stack: ${fmtS(d.doubleStackMinS)}–${fmtS(d.doubleStackMaxS)}.`
        : ''
      return {
        headline: `Risco de falha: ${curErr} → ${nextErr}`,
        items: [
          `Tempo de troca: ${fmtS(curRange.min)}–${fmtS(curRange.max)} → ${fmtS(nextRange.min)}–${fmtS(nextRange.max)}`,
          `Mesmo no nível 5, o risco de falha nunca chega a zero (3%).${ds}`,
        ],
        maintenanceAnnualAfter: maintenanceAfter,
      }
    }
    case 'driver_academy': {
      const cur = ACADEMY_LEVEL_BALANCE[f.level]
      const next = ACADEMY_LEVEL_BALANCE[nextLevel]
      if (!cur || !next) return null
      return {
        headline: 'Mais vagas e eficiência na formação',
        items: [
          `${cur.trainingSlots} → ${next.trainingSlots} vagas de treino simultâneas`,
          `Scouting: ${Math.round(cur.scoutingAccuracy * 100)}% → ${Math.round(next.scoutingAccuracy * 100)}%`,
          `Eficiência de treino: +${Math.round((cur.trainingEfficiency - 1) * 100)}% → +${Math.round((next.trainingEfficiency - 1) * 100)}%`,
          `Jovens vinculados: até ${cur.developmentCapacity} → ${next.developmentCapacity}`,
        ],
        maintenanceAnnualAfter: next.maintenanceAnnual,
      }
    }
    case 'cfd_cluster':
      return {
        headline: '+1 projeto de pesquisa aerodinâmica em simultâneo',
        items: [`${f.level} → ${nextLevel} projetos simultâneos`],
        maintenanceAnnualAfter: maintenanceAfter,
      }
    case 'wind_tunnel':
      return {
        headline: '+1 ensaio simultâneo de aerodinâmica e pneus',
        items: [`${f.level} → ${nextLevel} ensaios simultâneos`],
        maintenanceAnnualAfter: maintenanceAfter,
      }
    case 'industrial_structure':
      return {
        headline: '+1 fabricação simultânea na linha',
        items: [`${f.level} → ${nextLevel} fabricações simultâneas`],
        maintenanceAnnualAfter: maintenanceAfter,
      }
    case 'factory':
      return {
        headline: '+1 peça em produção simultânea',
        items: [
          `${f.level} → ${nextLevel} peças em produção`,
          'Condição inicial das peças melhora',
        ],
        maintenanceAnnualAfter: maintenanceAfter,
      }
    case 'design_center':
      return {
        headline: 'Projetos ainda mais precisos',
        items: ['Menor chance de falha e melhor nota mínima nos resultados'],
        maintenanceAnnualAfter: maintenanceAfter,
      }
    case 'operations_center':
      return {
        headline: 'Novos projetos até 1 rodada mais curtos',
        items: ['Cada nível reduz em 1 rodada a duração de um projeto novo'],
        maintenanceAnnualAfter: maintenanceAfter,
      }
    case 'simulator': {
      const cur = SIMULATOR_LEVELS[f.level]
      const next = SIMULATOR_LEVELS[nextLevel]
      if (!cur || !next) return null
      return {
        headline: `+${Math.round((next.feedbackAccuracyBonus - cur.feedbackAccuracyBonus) * 100)} p.p. na precisão do feedback`,
        items: [
          `${cur.hoursPerGp}h → ${next.hoursPerGp}h de simulador por GP`,
          `Fidelidade: ${Math.round(cur.fidelity * 100)}% → ${Math.round(next.fidelity * 100)}%`,
          `Custo por GP: ${formatUsdM(cur.costPerGpUsd)} → ${formatUsdM(next.costPerGpUsd)}`,
        ],
        maintenanceAnnualAfter: maintenanceAfter,
      }
    }
    default:
      return {
        headline: 'Melhorias de capacidade no próximo nível',
        items: [],
        maintenanceAnnualAfter: maintenanceAfter,
      }
  }
}

/** Texto completo exibido em "Ver detalhes" — explica o papel de cada instalação. */
export function buildDetailText(f: FacilityInfo): string[] {
  switch (f.code) {
    case 'factory':
      return [
        'A Fábrica é a linha de produção da equipe: cada nível coloca 1 peça a mais em produção simultânea e melhora a condição inicial das peças que saem dela — elas chegam ao carro em melhor estado.',
        'Diferença para a Estrutura Industrial: a Fábrica determina quanto e com qual qualidade se produz; a Estrutura Industrial garante o fluxo logístico que mantém as vagas de produção abastecidas.',
      ]
    case 'industrial_structure':
      return [
        'A Estrutura Industrial organiza logística, fornecimento e produtividade: cada nível adiciona 1 fabricação simultânea na linha de produção.',
        'Diferença para a Fábrica: a Estrutura Industrial mantém a produção abastecida (fluxo); a Fábrica determina a capacidade e a qualidade das peças produzidas.',
      ]
    case 'simulator': {
      const spec = SIMULATOR_LEVELS[f.level]
      if (!spec) return []
      return [
        `Preparação para o GP (treino ativo): ${spec.hoursPerGp}h de simulador por GP com fidelidade à pista de ${Math.round(spec.fidelity * 100)}%.`,
        `A cada GP, a sessão custa ${formatUsdM(spec.costPerGpUsd)} e melhora a precisão do feedback do piloto no treino livre em +${Math.round(spec.feedbackAccuracyBonus * 100)} pontos percentuais — o piloto sugere acertos de setup mais próximos do ideal.`,
        `O ganho de ritmo da Preparação para o GP tem teto de ${String(GP_PREP_MAX_GAIN_S).replace('.', ',')}s por volta.`,
        'Os demais treinos do simulador (classificação, ritmo de corrida, gestão de pneus, chuva e adaptação do reserva) ainda não estão disponíveis no jogo.',
      ]
    }
    case 'driver_academy': {
      const cap = ACADEMY_LEVEL_BALANCE[f.level]
      return cap ? cap.benefitsDescription : []
    }
    case 'pit_stop_center':
      return [
        'Determina o tempo da equipe de boxes, o risco de erro operacional em cada parada e o atraso do double stack (dois pilotos parando na mesma janela).',
        'O risco de falha nunca chega a zero: mesmo no nível 5 há 3% de chance de erro operacional.',
      ]
    case 'cfd_cluster':
      return ['Cada nível adiciona 1 projeto de pesquisa aerodinâmica simultâneo à equipe.']
    case 'wind_tunnel':
      return [
        'Cada nível adiciona 1 ensaio simultâneo de aerodinâmica ou pneus e melhora a nota do resultado das pesquisas.',
      ]
    case 'design_center':
      return [
        'Cada nível reduz a chance de falha dos projetos e melhora a nota mínima do resultado.',
      ]
    case 'operations_center':
      return ['Cada nível reduz em 1 rodada a duração de um projeto novo (mínimo de 1 rodada).']
    default:
      return []
  }
}

/** Nota discreta exibida quando a instalação já está no nível máximo. */
export function buildMaxLevelNote(f: FacilityInfo): string[] {
  switch (f.code) {
    case 'pit_stop_center':
      return [
        'A estrutura está completa: risco de falha de 3% e o tempo de troca mais rápido possível.',
      ]
    case 'driver_academy': {
      const cap = ACADEMY_LEVEL_BALANCE[5]
      return cap ? cap.benefitsDescription : ['A estrutura está completa.']
    }
    default:
      return ['A estrutura está completa — os benefícios atuais permanecem em todas as corridas.']
  }
}
