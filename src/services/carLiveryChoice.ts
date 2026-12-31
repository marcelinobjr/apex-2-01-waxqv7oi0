/**
 * LIV-02 FIX CARRO 2 — PERSISTÊNCIA DA LIVERY ESCOLHIDA POR CARRO/EQUIPE.
 *
 * O QUE HAVIA: a escolha na galeria da Garagem 2D era só `useState` — recarregar
 * a página e a livery do GP voltava. Pior: no carro 2 a linha exibida era a do
 * CARRO 1, porque `resolveTeamLiveriesPorGp` devolve TODAS as linhas da equipe
 * para os dois slots e nenhum consumidor filtrava pelo `driverId` do slot.
 * Resultado: card do Bortoleto exibindo "nº 27" e aplicação apontando para o
 * carro errado.
 *
 * O QUE TEM AGORA: a coleção PocketBase `career_car_liveries` (migrações
 * 0157/0158/0159) guarda UMA linha por (carreira, equipe, carro 1|2) com a
 * livery escolhida. O catálogo de liveries segue no repositório oficial
 * (APEX-ASSET-CANON-01) — aqui é só a ESCOLHA, nunca uma cópia da arte.
 * Falha de rede/regra deixa a livery do GP no lugar, com aviso pt-BR.
 *
 * APEX-I18N-ERRORS: toda mensagem desta tela é pt-BR.
 */

import pb from '@/lib/pocketbase/client'

export const CAR_LIVERIES_COLLECTION = 'career_car_liveries'

/** Carro 1 = titular, carro 2 = titular pareado. */
export type CarSlot = 1 | 2

export interface CarLiveryChoiceRecord {
  id: string
  career_id: string
  team_id: string
  car_slot: number
  livery_id: string
  livery_numero: string
  updated: string
}

export class CarLiveryChoiceError extends Error {}

/** Extrai a mensagem pt-BR de um erro PocketBase (APEX-I18N-ERRORS). */
function mensagemPtBr(err: unknown): string {
  if (err instanceof CarLiveryChoiceError) return err.message
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? (err as { status?: number }).status
      : undefined
  if (status === 404) {
    return 'A coleção de liveries da carreira não existe ainda. Recarregue a página.'
  }
  if (status === 400) {
    return 'A livery escolhida não pôde ser salva: dados inválidos para a carreira ativa.'
  }
  if (status === 401 || status === 403) {
    return 'Você não tem permissão para salvar a livery desta carreira.'
  }
  return 'Não foi possível falar com o servidor para salvar a livery. Tente de novo.'
}

function statusDe(err: unknown): number | undefined {
  return typeof err === 'object' && err !== null && 'status' in err
    ? (err as { status?: number }).status
    : undefined
}

function toIntSlot(slot: number): CarSlot {
  return slot === 2 ? 2 : 1
}

/** Lê a livery escolhida de um carro de uma equipe da carreira (null = padrão do GP). */
export async function lerLiveryEscolhida(
  careerId: string,
  teamId: string,
  carSlot: CarSlot,
): Promise<CarLiveryChoiceRecord | null> {
  const slot = toIntSlot(carSlot)
  if (!careerId || !teamId) return null
  try {
    return await pb
      .collection(CAR_LIVERIES_COLLECTION)
      .getFirstListItem<CarLiveryChoiceRecord>(
        `career_id = "${careerId}" && team_id = "${teamId}" && car_slot = ${slot}`,
      )
  } catch (err) {
    if (statusDe(err) === 404) return null // sem escolha salva: usa a do GP
    throw new CarLiveryChoiceError(mensagemPtBr(err))
  }
}

/** Lê as escolhas dos DOIS carros de uma equipe (posição 0 = carro 1). */
export async function lerLiveryEscolhidas(
  careerId: string,
  teamId: string,
): Promise<Array<CarLiveryChoiceRecord | null>> {
  const [um, dois] = await Promise.all([
    lerLiveryEscolhida(careerId, teamId, 1).catch(() => null),
    lerLiveryEscolhida(careerId, teamId, 2).catch(() => null),
  ])
  return [um, dois]
}

/**
 * Salva (ou atualiza) a livery escolhida de um carro. Idempotente: salvar a
 * mesma livery de novo não cria linha duplicada (unique career+team+car_slot).
 */
export async function salvarLiveryEscolhida(params: {
  careerId: string
  /** Dono da carreira (user_id) — a regra de create da coleção exige o campo. */
  userId: string
  teamId: string
  carSlot: CarSlot
  liveryId: string
  liveryNumero: string
}): Promise<CarLiveryChoiceRecord> {
  const { careerId, userId, teamId, liveryId, liveryNumero } = params
  const slot = toIntSlot(params.carSlot)
  if (!careerId) {
    throw new CarLiveryChoiceError('Nenhuma carreira ativa para salvar a livery.')
  }
  if (!teamId) {
    throw new CarLiveryChoiceError('Nenhuma equipe identificada para salvar a livery.')
  }
  if (!liveryId) {
    throw new CarLiveryChoiceError('Escolha uma livery antes de aplicar.')
  }
  if (!userId) {
    throw new CarLiveryChoiceError('Sessão sem usuário: entre de novo para salvar a livery.')
  }

  const atual = await lerLiveryEscolhida(careerId, teamId, slot)

  try {
    if (atual) {
      if (atual.livery_id === liveryId) return atual // já é essa: nada a fazer
      return await pb.collection(CAR_LIVERIES_COLLECTION).update(atual.id, {
        livery_id: liveryId,
        livery_numero: liveryNumero,
      })
    }
    return await pb.collection(CAR_LIVERIES_COLLECTION).create({
      career_id: careerId,
      user_id: userId,
      team_id: teamId,
      car_slot: slot,
      livery_id: liveryId,
      livery_numero: liveryNumero,
    })
  } catch (err) {
    throw new CarLiveryChoiceError(mensagemPtBr(err))
  }
}

/** Volta o carro ao padrão do GP: apaga a escolha salva daquele carro. */
export async function limparLiveryEscolhida(
  careerId: string,
  teamId: string,
  carSlot: CarSlot,
): Promise<void> {
  const slot = toIntSlot(carSlot)
  const atual = await lerLiveryEscolhida(careerId, teamId, slot)
  if (!atual) return
  try {
    await pb.collection(CAR_LIVERIES_COLLECTION).delete(atual.id)
  } catch (err) {
    throw new CarLiveryChoiceError(mensagemPtBr(err))
  }
}

export const carLiveryChoice = {
  CAR_LIVERIES_COLLECTION,
  lerLiveryEscolhida,
  lerLiveryEscolhidas,
  salvarLiveryEscolhida,
  limparLiveryEscolhida,
}
