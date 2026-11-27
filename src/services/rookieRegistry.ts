/**
 * APEX GP MANAGER 2.0 — ROOKIE-GEN-01B
 * Registro em memória de pilotos procedurais gerados para a carreira ativa.
 *
 * Permite que `findCanonicalDriver`, `assetsResolver` e as telas do jogo
 * resolvam pilotos gerados (`gen_<careerSeedHash>_<season>_<index>`) de forma
 * transparente e síncrona sem acoplamento circular com o catálogo estático de 188.
 */

import type { Driver } from '@/data/game'

// Mapa global em memória indexado por ID do piloto gerado
const proceduralDriversRegistry = new Map<string, Driver>()

/**
 * Registra um piloto procedural no registro em memória
 */
export function registerProceduralDriver(driver: Driver): void {
  if (!driver || !driver.id) return
  proceduralDriversRegistry.set(driver.id, driver)
}

/**
 * Registra uma lista de pilotos procedurais no registro em memória
 */
export function registerProceduralDrivers(driverList: Driver[]): void {
  if (!Array.isArray(driverList)) return
  for (const d of driverList) {
    if (d && d.id) {
      proceduralDriversRegistry.set(d.id, d)
    }
  }
}

/**
 * Obtém um piloto procedural registrado pelo seu ID
 */
export function getRegisteredProceduralDriver(id: string): Driver | undefined {
  if (!id) return undefined
  return proceduralDriversRegistry.get(id)
}

/**
 * Retorna todos os pilotos procedurais registrados atualmente
 */
export function getAllRegisteredProceduralDrivers(): Driver[] {
  return Array.from(proceduralDriversRegistry.values())
}

/**
 * Limpa o registro de pilotos procedurais (útil em testes e troca de carreira)
 */
export function clearProceduralDrivers(): void {
  proceduralDriversRegistry.clear()
}
