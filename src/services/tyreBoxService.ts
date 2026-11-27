/**
 * APEX GP Manager 2.0 — Serviço Canônico de Gestão do Pit Box e Troca de Pneus (TYRE-BOX-01)
 *
 * Responsável por:
 * 1. Avaliação canônica de elegibilidade e estados físicos dos jogos de pneus:
 *    - DISPONÍVEL: liberado para instalação
 *    - MONTADO: atualmente em uso no carro ativo
 *    - MONTADO_OUTRO_CARRO: alocado ou em uso no outro carro da escuderia
 *    - ESGOTADO: vida útil esgotada (100% desgaste / 0% vida)
 *    - DEVOLVIDO: entregue à FIA conforme regulamento
 *    - INDISPONÍVEL: bloqueado administrativamente / em uso
 * 2. Apresentação individualizada de todos os jogos elegíveis (Soft, Medium, Hard, Intermediate, Wet).
 * 3. Seleção exata por ID físico estável.
 * 4. Revalidação estrita pré-instalação (bloqueio se o jogo se tornou inelegível).
 * 5. Reutilização de pneus preservando desgaste acumulado, km e voltas do stint anterior.
 * 6. Opção de "Manter pneus atuais" sem substituição forçada de composto.
 */

import type {
  InteractiveDriverRuntimeState,
  InteractiveRaceSessionState,
  PhysicalTyreSet,
  TyreCompoundExtended,
} from './raceInteractiveModel'

export type PhysicalTyreStatus =
  | 'DISPONIVEL'
  | 'MONTADO'
  | 'INDISPONIVEL'
  | 'DEVOLVIDO'
  | 'ESGOTADO'
  | 'MONTADO_OUTRO_CARRO'

export interface TyreSetEvaluation {
  set: PhysicalTyreSet
  status: PhysicalTyreStatus
  statusLabel: string
  isEligible: boolean
  rejectionReason?: string
}

export interface SelectBestTyreOptions {
  activeDriverId?: string
  activeCarIndex?: 1 | 2
  otherDriverCurrentSetId?: string
  currentMountedSetId?: string
}

/**
 * TYRE-PIT-SELECTION-01 — Seleção automática do melhor jogo físico disponível de um composto.
 *
 * Regra:
 * Ao escolher um composto (SOFT, MEDIUM, HARD, INTERMEDIATE, WET) e existirem múltiplos jogos
 * físicos válidos desse composto, prioriza estritamente:
 * 1. Menor desgaste acumulado (wearPct crescente)
 * 2. Maior condição restante (lifePct decrescente)
 * 3. Desempate determinístico por identidade do jogo (id alfanumérico)
 *
 * Exclui jogos:
 * - Em uso pelo carro ativo ou pelo outro carro da equipe
 * - Alocados especificamente ao outro carro da equipe (isolamento Carro 1 vs Carro 2)
 * - Com desgaste esgotado (wearPct >= 100 ou lifePct <= 0)
 * - Marcados como isAvailable === false
 * - Devolvidos à FIA
 */
export function selectBestAvailableTyreSet(
  carIdentifier: string | number | undefined,
  compound: TyreCompoundExtended,
  inventory: PhysicalTyreSet[],
  options?: SelectBestTyreOptions,
): PhysicalTyreSet | undefined {
  if (!inventory || inventory.length === 0) return undefined

  // Normalização de carIndex e driverId a partir de carIdentifier e options
  let targetCarIndex: (1 | 2) | undefined = options?.activeCarIndex
  let targetDriverId: string | undefined = options?.activeDriverId

  if (typeof carIdentifier === 'number' && (carIdentifier === 1 || carIdentifier === 2)) {
    targetCarIndex = carIdentifier
  } else if (typeof carIdentifier === 'string') {
    if (carIdentifier === '1' || carIdentifier === 'car1' || carIdentifier === 'CAR_1') {
      targetCarIndex = 1
    } else if (carIdentifier === '2' || carIdentifier === 'car2' || carIdentifier === 'CAR_2') {
      targetCarIndex = 2
    } else if (!targetDriverId) {
      targetDriverId = carIdentifier
    }
  }

  // Filtragem estrita dos jogos elegíveis do composto
  const eligible = inventory.filter((set) => {
    // 1. Composto correspondente
    if (set.compound !== compound) return false

    // 2. Disponibilidade e integridade física
    if (set.isAvailable === false) return false
    const wear = set.wearPct ?? 0
    const life = set.lifePct ?? Math.max(0, 100 - wear)
    if (wear >= 100 || life <= 0) return false

    // 3. Checagem de devolução à FIA
    if ((set as { isReturnedToFia?: boolean }).isReturnedToFia) return false

    // 4. Não pode ser o jogo atualmente montado no outro carro
    if (options?.otherDriverCurrentSetId && set.id === options.otherDriverCurrentSetId) {
      return false
    }

    // 5. Não pode ser o jogo atualmente montado no próprio carro
    if (options?.currentMountedSetId && set.id === options.currentMountedSetId) {
      return false
    }

    // 6. Isolamento por Carro: nunca selecionar jogo alocado a outro carro
    if (targetCarIndex && set.allocatedToCarIndex && set.allocatedToCarIndex !== targetCarIndex) {
      return false
    }

    // 7. Isolamento por Piloto: se o set foi alocado a outro piloto diferente
    if (targetDriverId && set.allocatedToDriverId && set.allocatedToDriverId !== targetDriverId) {
      return false
    }

    return true
  })

  if (eligible.length === 0) return undefined

  // Ordenação canônica estável e determinística:
  // 1. Menor desgaste acumulado (wearPct crescente)
  // 2. Maior vida restante (lifePct decrescente)
  // 3. Desempate determinístico por id alfanumérico
  const sorted = [...eligible].sort((a, b) => {
    const wearA = a.wearPct ?? 0
    const wearB = b.wearPct ?? 0
    const wearDiff = wearA - wearB
    if (Math.abs(wearDiff) > 1e-4) {
      return wearDiff
    }

    const lifeA = a.lifePct ?? Math.max(0, 100 - wearA)
    const lifeB = b.lifePct ?? Math.max(0, 100 - wearB)
    const lifeDiff = lifeB - lifeA
    if (Math.abs(lifeDiff) > 1e-4) {
      return lifeDiff
    }

    return a.id.localeCompare(b.id)
  })

  return sorted[0]
}

export interface TyreChangeExecutionResult {
  success: boolean
  aborted: boolean
  rejectionReason?: string
  installedSetId?: string
  installedCompound?: TyreCompoundExtended
  startingWearPct?: number
  previousSetId?: string
  previousSetFinalWearPct?: number
  keptCurrent?: boolean
  state: InteractiveRaceSessionState
}

/**
 * Avalia o status físico de um conjunto de pneus para determinado piloto/carro.
 */
export function evaluatePhysicalTyreSet(
  tyreSet: PhysicalTyreSet,
  activeDriverId: string,
  activeCarIndex?: 1 | 2,
  otherDriverCurrentSetId?: string,
): TyreSetEvaluation {
  // 1. Montado atualmente neste carro
  if (
    tyreSet.allocatedToDriverId === activeDriverId &&
    tyreSet.isAvailable === false &&
    !otherDriverCurrentSetId?.includes(tyreSet.id)
  ) {
    // Pode ser o conjunto atualmente montado
  }

  // 2. Esgotado / Inoperante (vida esgotada)
  if (tyreSet.lifePct <= 0 || tyreSet.wearPct >= 100) {
    return {
      set: tyreSet,
      status: 'ESGOTADO',
      statusLabel: 'Esgotado / Inoperante',
      isEligible: false,
      rejectionReason: 'Vida útil esgotada (100% desgaste).',
    }
  }

  // 3. Montado no outro carro da escuderia
  if (
    otherDriverCurrentSetId === tyreSet.id ||
    (tyreSet.allocatedToCarIndex &&
      activeCarIndex &&
      tyreSet.allocatedToCarIndex !== activeCarIndex) ||
    (tyreSet.allocatedToDriverId && tyreSet.allocatedToDriverId !== activeDriverId)
  ) {
    return {
      set: tyreSet,
      status: 'MONTADO_OUTRO_CARRO',
      statusLabel: 'Montado no Outro Carro',
      isEligible: false,
      rejectionReason: `Alocado ao Carro #${tyreSet.allocatedToCarIndex || 'outro'}. Compartilhamento proibido.`,
    }
  }

  // 4. Se o conjunto estiver marcado como devolvido à FIA
  if ((tyreSet as { isReturnedToFia?: boolean }).isReturnedToFia) {
    return {
      set: tyreSet,
      status: 'DEVOLVIDO',
      statusLabel: 'Devolvido à FIA',
      isEligible: false,
      rejectionReason: 'Conjunto devolvido aos comissários da FIA.',
    }
  }

  // 5. Indisponível genérico
  if (!tyreSet.isAvailable) {
    return {
      set: tyreSet,
      status: 'INDISPONIVEL',
      statusLabel: 'Indisponível',
      isEligible: false,
      rejectionReason: 'Conjunto marcado como indisponível para este stint.',
    }
  }

  // 6. Disponível para montagem
  return {
    set: tyreSet,
    status: 'DISPONIVEL',
    statusLabel: 'Disponível',
    isEligible: true,
  }
}

/**
 * Obtém todos os jogos físicos do piloto avaliados por composto.
 */
export function getDriverTyreInventoryEvaluated(
  inventory: PhysicalTyreSet[],
  activeDriver: InteractiveDriverRuntimeState,
  otherDriver?: InteractiveDriverRuntimeState | null,
): TyreSetEvaluation[] {
  const otherCurrentSetId = otherDriver?.currentTyreSetId
  const activeCarIndex = activeDriver.carIndex || 1

  return inventory.map((set) => {
    // Se for exatamente o conjunto atualmente montado no carro ativo
    if (set.id === activeDriver.currentTyreSetId) {
      return {
        set,
        status: 'MONTADO',
        statusLabel: 'Montado Atualmente',
        isEligible: false,
        rejectionReason: 'Conjunto atualmente em uso no carro.',
      }
    }

    return evaluatePhysicalTyreSet(set, activeDriver.driverId, activeCarIndex, otherCurrentSetId)
  })
}

/**
 * Revalidação estrita antes da instalação de um conjunto no pit box.
 * Retorna se a operação é segura e autorizada.
 */
export function revalidateTyreSetForPitStop(
  state: InteractiveRaceSessionState,
  driverId: string,
  targetTyreSetId: string | undefined,
  keepCurrent: boolean = false,
): { valid: boolean; reason?: string; set?: PhysicalTyreSet } {
  if (keepCurrent) {
    return { valid: true }
  }

  if (!targetTyreSetId) {
    return { valid: false, reason: 'Nenhum conjunto físico de pneus foi selecionado.' }
  }

  const driver = state.drivers.find((d) => d.driverId === driverId)
  if (!driver) {
    return { valid: false, reason: `Piloto ${driverId} não encontrado na sessão.` }
  }

  const inv = state.playerTyreInventory[driverId] || []
  const foundSet = inv.find((s) => s.id === targetTyreSetId)

  if (!foundSet) {
    return {
      valid: false,
      reason: `Conjunto físico ID '${targetTyreSetId}' não encontrado no inventário da equipe.`,
    }
  }

  // Verificar se o outro carro está usando este conjunto agora
  const otherDriver = state.drivers.find((d) => d.isPlayerTeam && d.driverId !== driverId)
  if (otherDriver?.currentTyreSetId === targetTyreSetId) {
    return {
      valid: false,
      reason: `Conjunto ${targetTyreSetId} está montado simultaneamente no Carro #${otherDriver.carIndex || 2}.`,
    }
  }

  // Verificar se está alocado a outro carro
  if (
    foundSet.allocatedToCarIndex &&
    driver.carIndex &&
    foundSet.allocatedToCarIndex !== driver.carIndex
  ) {
    return {
      valid: false,
      reason: `Conjunto alocado ao Carro #${foundSet.allocatedToCarIndex}, não ao Carro #${driver.carIndex}.`,
    }
  }

  // Verificar se não está esgotado
  if (foundSet.lifePct <= 0 || foundSet.wearPct >= 100) {
    return {
      valid: false,
      reason: `Conjunto ${targetTyreSetId} está com 100% de desgaste (esgotado).`,
    }
  }

  // Verificar disponibilidade
  if (!foundSet.isAvailable) {
    return {
      valid: false,
      reason: `Conjunto ${targetTyreSetId} tornou-se indisponível antes do início da troca.`,
    }
  }

  return { valid: true, set: foundSet }
}

/**
 * Executa a troca física de pneus preservando:
 * 1. O jogo retirado: atualiza desgaste final acumulado, voltas do stint, marca como isAvailable = true (se life > 0).
 * 2. O jogo instalado: marca isAvailable = false, aplica desgaste inicial com o qual ele estava no banco.
 * 3. O ID físico: vincula estritamente o stint ao ID físico correto.
 */
export function executeTyreChangeInPitBox(
  state: InteractiveRaceSessionState,
  driverId: string,
  params: {
    targetTyreSetId?: string
    keepCurrent?: boolean
  },
): TyreChangeExecutionResult {
  const driverIdx = state.drivers.findIndex((d) => d.driverId === driverId)
  if (driverIdx < 0) {
    return {
      success: false,
      aborted: true,
      rejectionReason: 'Piloto não encontrado',
      state,
    }
  }

  const driver = { ...state.drivers[driverIdx] }
  const updatedDrivers = [...state.drivers]
  const updatedPlayerTyreInventory = { ...state.playerTyreInventory }
  const driverInventory = (updatedPlayerTyreInventory[driverId] || []).map((s) => ({ ...s }))
  updatedPlayerTyreInventory[driverId] = driverInventory

  // Caso 1: Manter pneu atual (não substitui jogo, não zera desgaste)
  if (params.keepCurrent) {
    updatedDrivers[driverIdx] = driver
    return {
      success: true,
      aborted: false,
      keptCurrent: true,
      installedSetId: driver.currentTyreSetId,
      installedCompound: driver.currentCompound,
      startingWearPct: driver.tyreWearPct,
      state: {
        ...state,
        drivers: updatedDrivers,
        playerTyreInventory: updatedPlayerTyreInventory,
      },
    }
  }

  // Caso 2: Revalidação estrita do conjunto físico
  const reval = revalidateTyreSetForPitStop(state, driverId, params.targetTyreSetId, false)
  if (!reval.valid || !reval.set) {
    return {
      success: false,
      aborted: true,
      rejectionReason: reval.reason || 'Conjunto indisponível para troca',
      state,
    }
  }

  const targetSet = driverInventory.find((s) => s.id === reval.set!.id)!
  const prevSetId = driver.currentTyreSetId
  let prevSetFinalWearPct: number | undefined

  // Preservar o conjunto retirado e retorná-lo ao banco
  if (prevSetId) {
    const prevSet = driverInventory.find((s) => s.id === prevSetId)
    if (prevSet) {
      prevSetFinalWearPct = driver.tyreWearPct
      prevSet.wearPct = Math.round(driver.tyreWearPct * 10) / 10
      prevSet.lifePct = Math.max(0, Math.round((100 - prevSet.wearPct) * 10) / 10)
      prevSet.lapsUsed = (prevSet.lapsUsed || 0) + (driver.tyreAgeLaps || 0)
      prevSet.condition =
        prevSet.lifePct >= 90
          ? 'NOVO'
          : prevSet.lifePct >= 70
            ? 'POUCO_USO'
            : prevSet.lifePct >= 40
              ? 'USADO'
              : 'MUITO_USO'
      // Se ainda tem vida útil, volta a ficar disponível no banco
      prevSet.isAvailable = prevSet.lifePct > 0
    }
  }

  // Instalar o novo jogo físico
  targetSet.isAvailable = false
  const startingWear = targetSet.wearPct || 0

  driver.currentTyreSetId = targetSet.id
  const prevComp = driver.currentCompound
  driver.currentCompound = targetSet.compound
  if (!driver.tyresUsed.includes(targetSet.compound)) {
    driver.tyresUsed = [...driver.tyresUsed, targetSet.compound]
  }
  driver.tyreAgeLaps = 0
  driver.tyreWearPct = startingWear

  updatedDrivers[driverIdx] = driver

  return {
    success: true,
    aborted: false,
    installedSetId: targetSet.id,
    installedCompound: targetSet.compound,
    startingWearPct: startingWear,
    previousSetId: prevSetId,
    previousSetFinalWearPct: prevSetFinalWearPct,
    state: {
      ...state,
      drivers: updatedDrivers,
      playerTyreInventory: updatedPlayerTyreInventory,
    },
  }
}
