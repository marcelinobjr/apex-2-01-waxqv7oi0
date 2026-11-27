/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0119: COMMISSIONER-01 FASE 2 — capacidade CAREER_COMMISSIONER.
 *
 * Adiciona o campo opcional `commissioner` (relation users, single) à coleção
 * `careers`. É a âncora da capacidade "CAREER_COMMISSIONER": o usuário apontado
 * pode operar administrativamente sobre TODAS as equipes DESTA carreira.
 *
 * REGRAS DA FASE 2 (spec verbatim):
 *  - Preserva os papéis existentes SUPERADMIN e PLAYER (campo `role` de users,
 *    migração 0042 — não é tocado aqui).
 *  - NENHUMA concessão automática: nenhum registro existente recebe o campo;
 *    nenhum Premium vira SUPERADMIN. O valor é atribuído manualmente/por fluxo
 *    futuro do Modo Comissário.
 *  - PLAYER continua sendo o dono da carreira (user_id), restrito à equipe que
 *    controla (managed_team_id) — validado no servidor pelo hook.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('careers')
    if (!col.fields.getByName('commissioner')) {
      col.fields.add(
        new RelationField({
          name: 'commissioner',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
          required: false,
        }),
      )
    }
    app.save(col)
    console.log('[0119] campo `commissioner` garantido em careers (sem concessão automática).')
  },
  (app) => {
    const col = app.findCollectionByNameOrId('careers')
    if (col.fields.getByName('commissioner')) {
      col.fields.removeByName('commissioner')
      app.save(col)
    }
    console.log('[0119 down] campo `commissioner` removido de careers.')
  },
)
