// pocketbase/hooks/rd_pipeline_target_component.js
// APEX 2.01 — Engenharia V2, Etapa D2-B1: COMPONENTE-ALVO EXPLÍCITO no
// pipeline de P&D (server-authoritative) — acoplado ao rd_pipeline.js.
//
// Este arquivo compõe o rd_pipeline.js SEM modificá-lo:
//  - Interfere APENAS na rota POST /backend/v1/rd/propose (via hook onRecord
//    não é possível — a rota é custom). O acoplamento real é feito no
//    rd_pipeline.js com uma chamada única a este módulo (require) na rota
//    propose, preservando todo o restante do comportamento legado.
//  - A validação de compatibilidade família × categoria é server-side e usa
//    as MESMAS regras de src/services/rdTargetComponentPolicy.ts
//    (RD_CATEGORY_TARGETS × atributos da família).
//
// Enquanto a flag RD_SPECIFICATIONS_ENABLED estiver desligada (default), a
// validação a seguir AINDA roda (gravar o alvo explícito é seguro e não
// altera o comportamento legado — o alvo fica apenas associado ao projeto,
// sem efeito na fabricação). O novo caminho de FABRICAÇÃO, esse sim, só
// existe com a flag ativa.

var RD_TARGET_FAMILIES = [
  'floor',
  'diffuser',
  'brakes',
  'front_wing',
  'rear_wing',
  'gearbox',
  'sidepods',
  'suspension',
]

var RD_FAMILY_ATTRIBUTES = {
  floor: ['aeroDownforce', 'aeroEfficiency'],
  diffuser: ['aeroDownforce', 'aeroEfficiency'],
  front_wing: ['aeroDownforce', 'aeroEfficiency'],
  rear_wing: ['aeroDownforce', 'aeroEfficiency'],
  sidepods: ['aeroDownforce', 'thermalManagement'],
  brakes: ['brakingPerformance'],
  gearbox: ['mechanicalGrip', 'chassisReliability'],
  suspension: ['mechanicalGrip', 'chassisBalance'],
}

var RD_CATEGORY_TARGETS = {
  aero: ['aeroDownforce', 'aeroEfficiency'],
  chassis: ['mechanicalGrip', 'chassisBalance'],
  braking: ['brakingPerformance'],
  tyre: ['tyrePreservation'],
  thermal: ['thermalManagement'],
  reliability: ['chassisReliability'],
}

/**
 * Valida o componente-alvo explícito de um projeto NOVO (rota propose).
 * - Ausente/vazio  → null (projeto legado, sem erro).
 * - Família inválida ou incompatível com a categoria → BadRequestError pt-BR.
 * Retorna a família canônica normalizada ou null.
 */
function validateRdTargetComponent(category, targetComponent) {
  if (targetComponent === undefined || targetComponent === null) return null
  var raw = String(targetComponent).trim()
  if (raw === '') return null

  if (RD_TARGET_FAMILIES.indexOf(raw) === -1) {
    throw new BadRequestError(
      'Família de componente-alvo inválida: ' +
        raw +
        '. Use uma das famílias canônicas não-PU (' +
        RD_TARGET_FAMILIES.join(', ') +
        ').',
    )
  }

  var familyAttributes = RD_FAMILY_ATTRIBUTES[raw] || []
  var categoryTargets = RD_CATEGORY_TARGETS[category] || []
  var compatible = false
  for (var i = 0; i < familyAttributes.length; i++) {
    if (categoryTargets.indexOf(familyAttributes[i]) !== -1) {
      compatible = true
      break
    }
  }
  if (!compatible) {
    throw new BadRequestError(
      'Componente-alvo incompatível com a área de engenharia "' +
        category +
        '": a família ' +
        raw +
        ' atua sobre (' +
        familyAttributes.join(', ') +
        ') e a área sobre (' +
        categoryTargets.join(', ') +
        '). Escolha uma família compatível.',
    )
  }
  return raw
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { validateRdTargetComponent: validateRdTargetComponent }
}
