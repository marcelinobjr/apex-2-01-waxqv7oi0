/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — migração 0144
 * AUTORIZAÇÃO SERVER-SIDE PARA TRANSIÇÃO DE CICLO DE VIDA DA ESPECIFICAÇÃO.
 *
 * PROBLEMA: o ESPEC-GUARD-01 protege `release_state` contra qualquer alteração —
 * inclusive a legítima, feita pela rota de liberação/arquivamento. Sem uma prova
 * verificável de que a alteração partiu de código server-side autorizado, abrir
 * o campo seria abrir para o cliente também (basta um PATCH).
 *
 * SOLUÇÃO: uma tabela de AUTORIZAÇÕES de uso ÚNICO. A rota de liberação grava
 * aqui o que pretende fazer, num registro imutável e com prazo curto. O hook da
 * guarda consome (marca como usado) essa autorização e só então libera o campo.
 *
 * PROPRIEDADES QUE ISSO GARANTE:
 *   - o cliente NÃO consegue forjar: createRule/updateRule/deleteRule são nulas,
 *     então só hook server-side (com $app) grava ou altera esta coleção;
 *   - a autorização é de USO ÚNICO: `consumed_at` a invalida para sempre;
 *   - a autorização tem PRAZO: `expires_at` curto (padrão 60 s);
 *   - a autorização é ESPECÍFICA: guarda o id do registro, o campo, o valor de
 *     origem e o valor de destino. Serve para uma transição, não para "qualquer
 *     coisa nesta especificação";
 *   - toda transição fica registrada aqui — é auditoria do próprio ciclo.
 *
 * NÃO altera nenhuma coleção existente. NÃO toca em resultado técnico.
 */
migrate(
  (app) => {
    const col = new Collection({
      name: 'rd_spec_lifecycle_auth',
      type: 'base',
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      schema: [
        {
          name: 'career_id',
          type: 'relation',
          required: true,
          maxSelect: 1,
          collectionId: app.findCollectionByNameOrId('careers').id,
          cascadeDelete: true,
        },
        {
          name: 'spec_record_id',
          type: 'text',
          required: true,
          max: 20,
        },
        {
          name: 'specification_id',
          type: 'text',
          required: false,
          max: 120,
        },
        {
          name: 'field',
          type: 'text',
          required: true,
          max: 40,
        },
        {
          name: 'from_value',
          type: 'text',
          required: false,
          max: 40,
        },
        {
          name: 'to_value',
          type: 'text',
          required: false,
          max: 40,
        },
        {
          name: 'action',
          type: 'text',
          required: true,
          max: 20,
        },
        {
          name: 'actor_user_id',
          type: 'text',
          required: true,
          max: 20,
        },
        {
          name: 'reason',
          type: 'text',
          required: false,
          max: 200,
        },
        {
          name: 'expires_at',
          type: 'date',
          required: true,
        },
        {
          name: 'consumed_at',
          type: 'date',
          required: false,
        },
        {
          name: 'consumer_context',
          type: 'text',
          required: false,
          max: 60,
        },
      ],
      indexes: [
        'CREATE INDEX idx_spec_auth_record ON rd_spec_lifecycle_auth (spec_record_id)',
        'CREATE INDEX idx_spec_auth_open ON rd_spec_lifecycle_auth (spec_record_id, consumed_at)',
      ],
    })
    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('rd_spec_lifecycle_auth'))
    } catch (_) {}
  },
)
