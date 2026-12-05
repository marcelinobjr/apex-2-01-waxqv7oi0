// pocketbase/hooks/rd_pipeline_target_component.js
// APEX 2.01 — Engenharia V2, Etapa D2-B1: COMPONENTE-ALVO EXPLÍCITO no
// pipeline de P&D (server-authoritative).
//
// A validação família × categoria vive INLINE no callback da rota propose do
// rd_pipeline.js (exigência da JSVM: cada callback executa em pool separado,
// sem acesso a declarações top-level — ReferenceError em runtime). Este
// arquivo permanece apenas como DOCUMENTAÇÃO canônica das regras espelhadas:
//  - Famílias válidas: as oito canônicas não-PU
//    (floor, diffuser, brakes, front_wing, rear_wing, gearbox, sidepods,
//    suspension) — mesmas regras de src/services/rdTargetComponentPolicy.ts;
//  - Compatibilidade: os atributos-alvo da família precisam intersectar os
//    atributos-alvo da categoria técnica (RD_CATEGORY_TARGETS);
//  - Ausente/vazio → projeto LEGADO (sem componente-alvo, sem erro);
//  - Família inválida ou incompatível → BadRequestError pt-BR;
//  - O alvo é OPCIONAL, definido SOMENTE na criação do projeto, e
//    permanentemente associado a ele (sem inferência retroativa);
//  - O novo caminho de FABRICAÇÃO só existe com a flag
//    RD_SPECIFICATIONS_ENABLED ativa no backend (default 'false').
//
// Regras canônicas (referência — não importar daqui em callbacks):
//   RD_FAMILY_ATTRIBUTES: floor/diffuser/front_wing/rear_wing = aeroDownforce +
//     aeroEfficiency; sidepods = aeroDownforce + thermalManagement;
//     brakes = brakingPerformance; gearbox = mechanicalGrip +
//     chassisReliability; suspension = mechanicalGrip + chassisBalance.
//   RD_CATEGORY_TARGETS: aero = aeroDownforce + aeroEfficiency;
//     chassis = mechanicalGrip + chassisBalance; braking = brakingPerformance;
//     tyre = tyrePreservation; thermal = thermalManagement;
//     reliability = chassisReliability.
