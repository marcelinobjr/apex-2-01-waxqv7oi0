// pocketbase/migrations/0127_rd_project_target_component.js
// APEX 2.01 — Engenharia V2, Etapa D2-B1: COMPONENTE-ALVO EXPLÍCITO.
//
// Campo ADITIVO em rd_projects: `target_component` (texto, opcional). Recebe
// uma das oito famílias canônicas não-PU (floor, diffuser, brakes, front_wing,
// rear_wing, gearbox, sidepods, suspension) quando o jogador ativa o novo
// modelo (flag RD_SPECIFICATIONS_ENABLED); projetos legados ficam com o campo
// vazio — SEM inferência retroativa.
//
// A migração é apenas estrutural: não altera dados existentes, não toca as
// migrações 0125/0126, não altera regras de API e não cria índice novo.

migrate(
  (app) => {
    const rd = app.findCollectionByNameOrId('rd_projects')
    const hasField = rd.fields.some((f) => f.name === 'target_component')
    if (!hasField) {
      rd.fields.add(
        new TextField({
          name: 'target_component',
          maxSize: 30,
        }),
      )
      app.save(rd)
    }
  },
  (app) => {
    const rd = app.findCollectionByNameOrId('rd_projects')
    try {
      rd.fields.removeByName('target_component')
      app.save(rd)
    } catch (_) {}
  },
)
