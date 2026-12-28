/**
 * src/services/aiMaintenanceService.ts
 *
 * AI-MAINTENANCE-01 (28/12/2026) — A EQUIPE DE IA PASSA A REVISAR O CARRO.
 *
 * O QUE ESTAVA ACONTECENDO (medido em 28/12/2026)
 * -----------------------------------------------
 * No GP do Canadá (R7), 15 dos 22 carros abandonaram — 14 por falha de freio.
 * A condição média dos freios INSTALADOS no grid era 14,9%, contra ~51% de
 * todos os outros oito tipos de peça. Três equipes (Red Bull, Aston Martin, Audi)
 * estavam com freio em 0%.
 *
 * A causa não era dinheiro nem descuido: `repairComponent` só é chamado pela
 * `TeamCarPage`, que é a tela do jogador. Nenhuma equipe de IA tinha, no código,
 * a ação de revisar. O freio desgasta 9% por GP e o carro começa a quebrar por
 * volta 40; sem manutenção, toda equipe de IA caminha para o freio em zero por
 * construção, e a quebra em massa deixa de ser evento e passa a ser rotina.
 *
 * COMO FUNCIONA
 * -------------
 * Depois de cada GP, cada equipe de IA avalia as peças instaladas e manda revisar
 * as que caíram abaixo do limiar. O custo é o MESMO que o jogo cobra do jogador
 * (`(100 − condição) × multiplicador + base`), debitado da carteira real da
 * equipe (`aiSolvencyService`), com a prioridade MINIMAL_MAINTENANCE — acima de
 * P&D e de gastos opcionais, abaixo de salários e da participação.
 *
 * Isso NÃO é caridade: é a ação que faltava. Quem não tem caixa não revisa e
 * quebra — a diferença é que agora quebrar é consequência de decisão financeira,
 * e não de uma tela que só existia para o jogador.
 */

import pb from '@/lib/pocketbase/client'
import {
  authorizeAndDebitAiExpense,
  aiSolvencyService,
  type AiTeamWallet,
} from './aiSolvencyService'
import type { CareerRecord, CareerStateRecord } from './career'
import type { CarComponentRecord } from './teamManagement'

/**
 * Limiar de revisão.
 *
 * 40% é onde a curva de penalidade do freio começa a doer de verdade
 * (`brakeWearConfig`: 50% → 0,17 s/volta; 35% → 0,33 s) e onde o risco agregado
 * de quebra sobe de forma visível. Revisar antes disso seria gastar cedo demais;
 * depois, é correr com peça comprometida.
 */
export const MAINTENANCE_THRESHOLD_PCT = 40

/** Custo de revisão — a mesma fórmula da TeamCarPage, para não haver dois preços. */
export function repairCostFor(
  component: Pick<CarComponentRecord, 'component_type' | 'condition_pct'>,
): number {
  const isEngine = component.component_type === 'engine'
  const baseCost = isEngine ? 400_000 : 150_000
  const wearMultiplier = isEngine ? 35_000 : 15_000
  const desgaste = Math.max(0, 100 - Number(component.condition_pct ?? 100))
  return Math.round(desgaste * wearMultiplier + baseCost)
}

export interface AiMaintenanceResult {
  careerId: string
  round: number
  teamsProcessed: number
  componentsRepaired: number
  totalSpentUsd: number
  blockedByCash: number
  details: Array<{
    teamId: string
    componentType: string
    costUsd: number
    conditionBefore: number
  }>
}

/**
 * Roda a manutenção das equipes de IA para a carreira, uma vez por GP.
 *
 * Idempotência: não grava recibo próprio — a proteção vem do próprio estado da
 * peça. Se a condição já foi restaurada para 100, ela não entra na lista da
 * próxima execução. Reprocessar o mesmo GP não gasta duas vezes porque não há
 * o que revisar.
 */
export async function runAiTeamMaintenance(params: {
  career: CareerRecord
  careerState: CareerStateRecord
  round: number
  threshold?: number
}): Promise<AiMaintenanceResult> {
  const { career, careerState, round } = params
  const threshold = params.threshold ?? MAINTENANCE_THRESHOLD_PCT

  const resultado: AiMaintenanceResult = {
    careerId: career.id,
    round,
    teamsProcessed: 0,
    componentsRepaired: 0,
    totalSpentUsd: 0,
    blockedByCash: 0,
    details: [],
  }

  try {
    const pecas = await pb.collection('car_components').getFullList<CarComponentRecord>({
      filter: `career_id = "${career.id}" && is_installed = true && condition_pct < ${threshold}`,
    })
    if (pecas.length === 0) return resultado

    // Agrupa por equipe — a autorização de despesa é por equipe, não por peça.
    const porEquipe = new Map<string, CarComponentRecord[]>()
    for (const p of pecas) {
      const tid = String(p.team_id || '')
      if (!tid) continue
      // A equipe do jogador NÃO entra: quem decide revisar o carro dele é ele.
      if (tid === career.managed_team_id) continue
      const lista = porEquipe.get(tid) || []
      lista.push(p)
      porEquipe.set(tid, lista)
    }

    let estadoAtual = careerState

    for (const [teamId, lista] of porEquipe.entries()) {
      // Mais desgastadas primeiro: se o caixa não cobrir todas, as piores são
      // revisadas — é a escolha que evita a quebra mais provável.
      const ordenadas = [...lista].sort((a, b) => Number(a.condition_pct) - Number(b.condition_pct))

      for (const peca of ordenadas) {
        const custo = repairCostFor(peca)

        const { wallet } = await aiSolvencyService.getOrCreateAiWallet({
          career,
          careerState: estadoAtual,
          teamId,
        })

        const auth = authorizeAndDebitAiExpense(
          wallet,
          {
            costUsd: custo,
            priority: 'MINIMAL_MAINTENANCE',
            actionType: 'COMPONENT_REPAIR',
            description: `Revisão de ${peca.component_type} (${Math.round(Number(peca.condition_pct))}%)`,
            round,
          },
          career.id,
          career.current_year || 2026,
        )

        if (!auth.authorized) {
          resultado.blockedByCash += 1
          continue
        }

        // Restaura a peça e registra no histórico de uso, como o reparo do jogador.
        const agora = new Date().toISOString()
        const historico = Array.isArray(peca.usage_history) ? peca.usage_history : []
        await pb.collection('car_components').update(peca.id, {
          condition_pct: 100,
          usage_history: [
            ...historico,
            {
              sessionType: 'REPAIR',
              round,
              circuitId: '',
              trackName: `Revisão — equipe ${teamId}`,
              distanceKm: 0,
              wearDeltaPct: -(100 - Number(peca.condition_pct)),
              conditionBeforePct: Number(peca.condition_pct),
              conditionAfterPct: 100,
              timestamp: agora,
            },
          ],
        })

        estadoAtual = await aiSolvencyService.saveAiWallet(estadoAtual, auth.newWallet)

        resultado.componentsRepaired += 1
        resultado.totalSpentUsd += custo
        resultado.details.push({
          teamId,
          componentType: String(peca.component_type),
          costUsd: custo,
          conditionBefore: Number(peca.condition_pct),
        })
      }

      resultado.teamsProcessed += 1
    }
  } catch (err) {
    console.warn('[AI-MAINTENANCE-01] falha ao processar manutenção das equipes de IA:', err)
  }

  return resultado
}

export default runAiTeamMaintenance
