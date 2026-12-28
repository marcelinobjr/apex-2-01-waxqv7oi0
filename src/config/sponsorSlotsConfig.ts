/**
 * src/config/sponsorSlotsConfig.ts
 *
 * SPONSOR-SLOTS-01 (28/12/2026) — TODOS OS LUGARES DE PATROCÍNIO SÃO CONTRATÁVEIS.
 *
 * PEDIDO DO DONO, palavra por palavra:
 *   "precisamos também melhorar a questão dos patrocinios, tenho que poder
 *    contratar patrocinios para todos os lugares disponíveis se tiver oferta."
 *
 * O DEFEITO MEDIDO
 * ----------------
 * O jogo já desenha 24 lugares de patrocínio na aba Identidade Comercial: 8 áreas
 * no carro (asa dianteira, bico, sidepods, cobertura do motor, asa traseira,
 * difusor, halo/espelhos) e 8 áreas no macacão de CADA piloto (peito, ombros,
 * mangas, costados, coxas, costas). Só que a contratação não conhecia lugar
 * nenhum:
 *
 *   1. `MAX_ACTIVE_SECONDARY_SPONSORS = 3` — o mercado parava em 3 secundários,
 *      com 24 lugares desenhados e vazios.
 *   2. `acceptSponsorProposal` marcava como REJECTED todas as outras ofertas do
 *      mesmo tipo. Assinar um secundário invalidava os outros cinco da lista.
 *   3. `getOrInitializeSponsorProposals` só gerava ofertas quando não havia
 *      NENHUMA para a equipe. Depois da primeira leva, o mercado nunca mais
 *      abria — a tela ficava com "0 ofertas" para sempre, mesmo com lugares livres.
 *
 * O MODELO
 * --------
 * Cada lugar é um SLOT. Um patrocinador ocupa um slot; o slot ocupado não recebe
 * outra oferta. O título (patrocinador principal) ocupa o slot `title`, que
 * corresponde às áreas PREMIUM — e é o único que impõe exclusividade, porque é
 * assim no desporto: um title sponsor por equipe.
 *
 * Os outros 22 lugares aceitam um patrocinador cada, desde que exista oferta.
 *
 * A ORDEM DOS SLOTS É A ORDEM DO VALOR: asa dianteira/sidepods (PRINCIPAL) valem
 * mais que o halo (APOIO), e o peito do piloto é o mais caro de todos. O
 * multiplicador aplica essa hierarquia sobre a faixa do tier econômico — o teto
 * continua sendo o do tier, então a soma de tudo nunca vira dinheiro mágico.
 */

import type { SponsorAreaCategory } from '@/pages/finances/commercialIdentityModel'

export interface SponsorSlot {
  id: string
  label: string
  /** Onde o adesivo vai (para a tela). */
  surface: string
  category: SponsorAreaCategory
  /**
   * Peso relativo do lugar, aplicado sobre o valor anual da faixa do tier.
   * 1.0 = valor de tabela; 1.25 = área premium (peito); 0.35 = área de apoio.
   */
  valueWeight: number
}

/** O slot do patrocinador principal (title sponsor) — exclusivo por equipe. */
export const TITLE_SLOT_ID = 'title'

export const TITLE_SLOT: SponsorSlot = {
  id: TITLE_SLOT_ID,
  label: 'Patrocinador principal (title)',
  surface: 'Peito do macacão + asa dianteira',
  category: 'PREMIUM',
  valueWeight: 2.4,
}

/**
 * Os 24 lugares, na ordem em que o dinheiro aparece: primeiro os do carro, do
 * mais visível ao menos, depois o macacão de cada piloto.
 */
export const SPONSOR_SLOTS: SponsorSlot[] = [
  // ---- Carro (8) ----
  {
    id: 'car-front-wing',
    label: 'Asa dianteira',
    surface: 'Plano principal + flap',
    category: 'PRINCIPAL',
    valueWeight: 1.15,
  },
  {
    id: 'car-sidepod-right',
    label: 'Sidepod direito',
    surface: 'Flanco do sidepod',
    category: 'PRINCIPAL',
    valueWeight: 1.1,
  },
  {
    id: 'car-sidepod-left',
    label: 'Sidepod esquerdo',
    surface: 'Flanco do sidepod',
    category: 'PRINCIPAL',
    valueWeight: 1.1,
  },
  {
    id: 'car-rear-wing',
    label: 'Asa traseira',
    surface: 'Plano principal',
    category: 'PRINCIPAL',
    valueWeight: 1.05,
  },
  {
    id: 'car-nose',
    label: 'Bico',
    surface: 'Capô do bico',
    category: 'SECONDARY',
    valueWeight: 0.85,
  },
  {
    id: 'car-engine-cover',
    label: 'Cobertura do motor',
    surface: 'Cresta + aleta',
    category: 'SECONDARY',
    valueWeight: 0.8,
  },
  {
    id: 'car-diffuser',
    label: 'Difusor',
    surface: 'Difusor + light box',
    category: 'SECONDARY',
    valueWeight: 0.6,
  },
  {
    id: 'car-halo-mirror',
    label: 'Halo e espelhos',
    surface: 'Halo + espelhos',
    category: 'SUPPORT',
    valueWeight: 0.35,
  },

  // ---- Piloto 1 (8) ----
  {
    id: 'driver1-chest',
    label: 'Peito — piloto 1',
    surface: 'Peitoral',
    category: 'PREMIUM',
    valueWeight: 1.25,
  },
  {
    id: 'driver1-back',
    label: 'Costas — piloto 1',
    surface: 'Dorsal',
    category: 'PRINCIPAL',
    valueWeight: 1.0,
  },
  {
    id: 'driver1-shoulders',
    label: 'Ombros — piloto 1',
    surface: 'Ombreiras',
    category: 'SECONDARY',
    valueWeight: 0.7,
  },
  {
    id: 'driver1-sleeve-right',
    label: 'Manga direita — piloto 1',
    surface: 'Manga + punho',
    category: 'SECONDARY',
    valueWeight: 0.55,
  },
  {
    id: 'driver1-sleeve-left',
    label: 'Manga esquerda — piloto 1',
    surface: 'Manga + punho',
    category: 'SECONDARY',
    valueWeight: 0.55,
  },
  {
    id: 'driver1-side-right',
    label: 'Costado direito — piloto 1',
    surface: 'Costado',
    category: 'SUPPORT',
    valueWeight: 0.4,
  },
  {
    id: 'driver1-side-left',
    label: 'Costado esquerdo — piloto 1',
    surface: 'Costado',
    category: 'SUPPORT',
    valueWeight: 0.4,
  },
  {
    id: 'driver1-thighs',
    label: 'Coxas — piloto 1',
    surface: 'Coxas',
    category: 'SUPPORT',
    valueWeight: 0.3,
  },

  // ---- Piloto 2 (8) ----
  {
    id: 'driver2-chest',
    label: 'Peito — piloto 2',
    surface: 'Peitoral',
    category: 'PREMIUM',
    valueWeight: 1.2,
  },
  {
    id: 'driver2-back',
    label: 'Costas — piloto 2',
    surface: 'Dorsal',
    category: 'PRINCIPAL',
    valueWeight: 0.95,
  },
  {
    id: 'driver2-shoulders',
    label: 'Ombros — piloto 2',
    surface: 'Ombreiras',
    category: 'SECONDARY',
    valueWeight: 0.68,
  },
  {
    id: 'driver2-sleeve-right',
    label: 'Manga direita — piloto 2',
    surface: 'Manga + punho',
    category: 'SECONDARY',
    valueWeight: 0.52,
  },
  {
    id: 'driver2-sleeve-left',
    label: 'Manga esquerda — piloto 2',
    surface: 'Manga + punho',
    category: 'SECONDARY',
    valueWeight: 0.52,
  },
  {
    id: 'driver2-side-right',
    label: 'Costado direito — piloto 2',
    surface: 'Costado',
    category: 'SUPPORT',
    valueWeight: 0.38,
  },
  {
    id: 'driver2-side-left',
    label: 'Costado esquerdo — piloto 2',
    surface: 'Costado',
    category: 'SUPPORT',
    valueWeight: 0.38,
  },
  {
    id: 'driver2-thighs',
    label: 'Coxas — piloto 2',
    surface: 'Coxas',
    category: 'SUPPORT',
    valueWeight: 0.28,
  },
]

/** Todos os slots, incluindo o do patrocinador principal. */
export const ALL_SPONSOR_SLOTS: SponsorSlot[] = [TITLE_SLOT, ...SPONSOR_SLOTS]

/** Quantos lugares secundários existem: 24. */
export const MAX_SECONDARY_SLOTS = SPONSOR_SLOTS.length

/**
 * Quantas ofertas o mercado mantém abertas ao mesmo tempo.
 *
 * Não abre oferta para os 24 lugares de uma vez: o mercado mostra o que está
 * disponível, e conforme o jogador assina, novas ofertas aparecem nos lugares que
 * sobraram. É o comportamento de um mercado real — e evita despejar 25 linhas na
 * tela e 25 registros no ledger a cada rodada.
 */
export const MAX_OPEN_OFFERS_PER_TEAM = 8

export function getSponsorSlot(slotId: string | undefined | null): SponsorSlot | null {
  if (!slotId) return null
  if (slotId === TITLE_SLOT_ID) return TITLE_SLOT
  return SPONSOR_SLOTS.find((s) => s.id === slotId) || null
}

/** Slots ainda livres, dada a lista de slots já ocupados. */
export function availableSlots(occupiedSlotIds: string[]): SponsorSlot[] {
  const ocupados = new Set(occupiedSlotIds.filter(Boolean))
  return SPONSOR_SLOTS.filter((s) => !ocupados.has(s.id))
}
