/**
 * LIV-02 FIX CARRO 2 (01/01/2027) — PERSISTÊNCIA DA LIVERY ESCOLHIDA.
 *
 * O QUE HAVIA: a escolha na galeria da Garagem 2D era só `useState` — recarregar
 * a página e a livery do CSV voltava. Pior: no carro 2 a linha exibida era a do
 * CARRO 1, porque `resolveTeamLiveriesPorGp` devolve TODAS as linhas da equipe
 * para os dois slots e nenhum dos consumidores filtrava pelo `driverId` do slot.
 * Resultado: card do Bortoleto exibindo "nº 27" e a aplicação apontando para o
 * carro errado.
 *
 * O QUE TEM AGORA: uma coleção PocketBase por carreira (`career_car_liveries`,
 * migração 0157) guarda UMA linha por carro (1 ou 2) com a livery escolhida.
 * Leitura e escrita SEMPRE com `career_id` — nada de estado local como fonte de
 * verdade. Falha de rede/regra deixa a livery do GP no lugar, com aviso pt-BR.
 *
 * APEX-I18N-ERRORS: toda mensagem desta tela é pt-BR.
 */

import pb from '@/lib/pocketbase/client'

export const CAR_LIVERIES_COLLECTION = 'career_car_liveries'

/** Carro 1 = titular, carro 2 = titular pareado. Índice do slot (0-based). */
export type CarSlot = 1 | 2

export interface CarLiveryChoiceRecord {
  id: string
  career_id: string
  car_slot: number
  livery_id: string
  livery_numero: string
  updated: string
}

export class CarLiveryChoiceError extends Error {}

/** Extrai a mensagem pt-BR de um erro PocketBase para a APEX-I18N-ERRORS. */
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

function toIntSlot(slot: number): CarSlot {
  return slot === 2 ? 2 : 1
}

/** Lê a livery escolhida de um carro da carreira ativa (null = padrão do GP). */
export async function lerLiveryEscolhida(
  careerId: string,
  carSlot: CarSlot,
): Promise<CarLiveryChoiceRecord | null> {
  const slot = toIntSlot(carSlot)
  try {
    return await pb
      .collection(CAR_LIVERIES_COLLECTION)
      .getFirstListItem<CarLiveryChoiceRecord>(`career_id = "${careerId}" && car_slot = ${slot}`)
  } catch (err) {
    const status =
      typeof err === 'object' && err !== null && 'status' in err
        ? (err as { status?: number }).status
        : undefined
    if (status === 404) return null // sem escolha salva: usa a do GP
    throw new CarLiveryChoiceError(mensagemPtBr(err))
  }
}

/** Lê as escolhas dos DOIS carros de uma vez (posição 0 = carro 1). */
export async function lerLiveryescolhidas(
  careerId: string,
): Promise<Array<CarLiveryChoiceRecord | null>> {
  const [um, dois] = await Promise.all([
    lerLiveryEscolhida(careerId, 1).catch(() => null),
    lerLiveryEscolhida(careerId, 2).catch(() => null),
  ])
  return [um, dois]
}

/**
 * Salva (ou atualiza) a livery escolhida de um carro. Idempotente: salvar a
 * mesma livery de novo não cria linha duplicada (unique career_id+car_slot).
 */
export async function salvarLiveryEscolhida(params: {
  careerId: string
  carSlot: CarSlot
  liveryId: string
  liveryNumero: string
}): Promise<CarLiveryChoiceRecord> {
  const { careerId, liveryId, liveryNumero } = params
  const slot = toIntSlot(params.carSlot)
  if (!careerId) {
    throw new CarLiveryChoiceError('Nenhuma carreira ativa para salvar a livery.')
  }
  if (!liveryId) {
    throw new CarLiveryChoiceError('Escolha uma livery antes de aplicar.')
  }

  const atual = await lerLiveryEscolhida(careerId, slot).catch((err) => {
    // Falha de leitura não pode mascarar a escrita: repassa o erro pt-BR.
    if (err instanceof CarLiveryChoiceError) throw err
    throw new CarLiveryChoiceError(mensagemPtBr(err))
  })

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
      car_slot: slot,
      livery_id: liveryId,
      livery_numero: liveryNumero,
    })
  } catch (err) {
    throw new CarLiveryChoiceError(mensagemPtBr(err))
  }
}

/** Volta o carro ao padrão do GP: apaga a escolha salva daquele slot. */
export async function limparLiveryEscolhida(careerId: string, carSlot: CarSlot): Promise<void> {
  const slot = toIntSlot(carSlot)
  const atual = await lerLiveryEscolhida(careerId, slot).catch((err) => {
    if (err instanceof CarLiveryChoiceError) throw err
    throw new CarLiveryChoiceError(mensagemPtBr(err))
  })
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
  lerLiveryescolhidas,
  salvarLiveryEscolhida,
  limparLiveryEscolhida,
}
