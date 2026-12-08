/**
 * APEX 2.01 — F1A-VIS-02: nomenclatura canônica das oito famílias de
 * componentes de chassi, única em toda a página Carro & Engenharia.
 * Identificadores internos (component_type) permanecem inalterados.
 */

export const CANONICAL_FAMILY_NAMES = {
  floor: 'Assoalho',
  diffuser: 'Difusor traseiro',
  brakes: 'Freios',
  front_wing: 'Asa dianteira',
  rear_wing: 'Asa traseira',
  gearbox: 'Transmissão',
  sidepods: 'Laterais e radiadores',
  suspension: 'Suspensão',
} as const

export type CanonicalFamilyType = keyof typeof CANONICAL_FAMILY_NAMES

export function canonicalFamilyOrder(): CanonicalFamilyType[] {
  return [
    'floor',
    'diffuser',
    'brakes',
    'front_wing',
    'rear_wing',
    'gearbox',
    'sidepods',
    'suspension',
  ]
}

export function canonicalFamilyByType(type: string): string {
  return CANONICAL_FAMILY_NAMES[type as CanonicalFamilyType] ?? type
}
