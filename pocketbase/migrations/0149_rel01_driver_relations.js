/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0149: REL-01 — RELACIONAMENTOS ENTRE PILOTOS
 *
 * POR QUE
 * -------
 * A missão REL-01 exige memória interpessoal DIRICIONAL entre pilotos
 * (A → B ≠ B → A), persistente, que sobreviva a transferências e troca de
 * temporada, e que produza consequência esportiva e de mercado.
 *
 * Medido antes de escrever (auditoria em work/rel01/AUDITORIA.md): o projeto
 * NÃO tinha nenhuma estrutura piloto × piloto. O que existia era
 * `weekendResentment` (piloto × EQUIPE, morre no fim de semana) e
 * `driverMoraleService` (moral de temporada, deliberadamente isolada de eventos
 * de pista). Nenhum dos dois serve como relação entre dois pilotos.
 *
 * DESENHO
 * -------
 * Duas coleções, ambas ESPARSAS (só existe linha para par com fato real):
 *
 * - `driver_relations`       uma linha por PAR e DIREÇÃO (A→B).
 * - `driver_relation_events` histórico append-only com `event_key` ÚNICO por
 *                            carreira → idempotência de graça.
 *
 * O ESTADO É DERIVADO, NÃO COLUNA LIVRE: `state` é gravado, mas sempre
 * calculado de `score` pela mesma função (`relationStateOf`) no serviço. A
 * fonte única continua sendo `score`.
 *
 * SEM MATRIZ N×N: nenhuma linha é criada aqui. O serviço só cria a direção que
 * um evento real tocou. Um grid de 22 pilotos geraria 462 direções sem fato.
 *
 * SEGURANÇA
 * ---------
 * - Coleções NOVAS: nada existente é alterado.
 * - Zero backfill: carreira antiga abre com zero relações (neutro 50 em
 *   leitura), sem mexer em histórico ou moral preexistente (T01).
 * - `createRule/updateRule/deleteRule = null`: SÓ o backend escreve. O jogador
 *   não altera relacionamento por chamada direta à API (T20).
 */

migrate(
  (app) => {
    // =====================================================================
    // 1. driver_relations — uma linha por PAR e DIREÇÃO
    // =====================================================================
    const relations = new Collection({
      name: 'driver_relations',
      type: 'base',
      listRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)",
      viewRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        {
          name: 'career_id',
          type: 'relation',
          required: true,
          maxSelect: 1,
          collectionId: app.findCollectionByNameOrId('careers').id,
          cascadeDelete: true,
        },
        {
          name: 'user_id',
          type: 'relation',
          required: true,
          maxSelect: 1,
          collectionId: '_pb_users_auth_',
          cascadeDelete: true,
        },
        // Identidades ESTÁVEIS: `driver_id` é texto (ex. `pil_0069`), igual ao
        // resto do projeto. Não é relation porque o piloto pode sair do
        // catálogo ativo e a memória deve sobreviver.
        { name: 'from_driver_id', type: 'text', required: true, max: 40 },
        { name: 'to_driver_id', type: 'text', required: true, max: 40 },

        { name: 'score', type: 'number', required: true, min: 0, max: 100 },
        {
          name: 'state',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['ALLY', 'GOOD', 'NEUTRAL', 'TENSION', 'RIVALRY', 'HOSTILE'],
        },

        // Para o painel não precisar ler o histórico inteiro só para explicar.
        { name: 'last_reason', type: 'text', required: false, max: 300 },
        { name: 'last_reason_label', type: 'text', required: false, max: 120 },
        { name: 'last_event_key', type: 'text', required: false, max: 200 },
        { name: 'last_delta', type: 'number', required: false },
        { name: 'last_season_year', type: 'number', required: false, onlyInt: true },
        { name: 'last_round', type: 'number', required: false, onlyInt: true },

        // Contadores de gatilho: é aqui que "não disparar infinitamente" (T07)
        // e "reincidência pesa mais" saem do papel sem varrer o histórico.
        { name: 'hierarchy_grudges', type: 'number', required: false, min: 0 },
        { name: 'order_complied', type: 'number', required: false, min: 0 },
        { name: 'order_reluctant', type: 'number', required: false, min: 0 },
        { name: 'order_refused', type: 'number', required: false, min: 0 },
        { name: 'on_track_incidents', type: 'number', required: false, min: 0 },
        { name: 'positive_events', type: 'number', required: false, min: 0 },
        { name: 'conflicts_active', type: 'number', required: false, min: 0 },

        // Recuperação gradual ancorada em GP (a spec proíbe usar relógio real).
        { name: 'last_conflict_season', type: 'number', required: false, onlyInt: true },
        { name: 'last_conflict_round', type: 'number', required: false, onlyInt: true },
        { name: 'recovery_anchor_season', type: 'number', required: false, onlyInt: true },
        { name: 'recovery_anchor_round', type: 'number', required: false, onlyInt: true },

        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_drv_rel_direction ON driver_relations (career_id, from_driver_id, to_driver_id)',
        'CREATE INDEX idx_drv_rel_from ON driver_relations (career_id, from_driver_id)',
        'CREATE INDEX idx_drv_rel_to ON driver_relations (career_id, to_driver_id)',
        'CREATE INDEX idx_drv_rel_state ON driver_relations (career_id, state)',
      ],
    })

    app.save(relations)

    // =====================================================================
    // 2. driver_relation_events — histórico append-only (idempotente)
    // =====================================================================
    const events = new Collection({
      name: 'driver_relation_events',
      type: 'base',
      listRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)",
      viewRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        {
          name: 'career_id',
          type: 'relation',
          required: true,
          maxSelect: 1,
          collectionId: app.findCollectionByNameOrId('careers').id,
          cascadeDelete: true,
        },
        {
          name: 'user_id',
          type: 'relation',
          required: true,
          maxSelect: 1,
          collectionId: '_pb_users_auth_',
          cascadeDelete: true,
        },
        { name: 'from_driver_id', type: 'text', required: true, max: 40 },
        { name: 'to_driver_id', type: 'text', required: true, max: 40 },

        // Chave estável do acontecimento: garante "aplica UMA vez" mesmo com
        // retry, reload, replay ou reprocessamento do GP (T04).
        { name: 'event_key', type: 'text', required: true, max: 200 },

        {
          name: 'trigger',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: [
            'HIERARCHY',
            'TITLE_FIGHT',
            'UPGRADE_PRIORITY',
            'TEAM_ORDER',
            'ON_TRACK',
            'CONTRACT',
            'RECOVERY',
            'COOPERATION',
            'MANAGER_TALK',
            'MANAGER_MEETING',
          ],
        },

        // Magnitude com SINAL: negativo piora, positivo melhora.
        { name: 'delta', type: 'number', required: true, min: -20, max: 20 },
        { name: 'score_before', type: 'number', required: false },
        { name: 'score_after', type: 'number', required: false },

        { name: 'reason_label', type: 'text', required: false, max: 120 },
        { name: 'reason', type: 'text', required: false, max: 300 },

        { name: 'season_year', type: 'number', required: false, onlyInt: true },
        { name: 'round', type: 'number', required: false, onlyInt: true },
        { name: 'event_id', type: 'text', required: false, max: 40 },

        // Contexto do fato, para auditoria. Nunca texto de rádio como fonte.
        { name: 'context', type: 'json', required: false, maxSize: 20000 },

        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_drv_rel_evt_key ON driver_relation_events (career_id, event_key)',
        'CREATE INDEX idx_drv_rel_evt_pair ON driver_relation_events (career_id, from_driver_id, to_driver_id)',
        'CREATE INDEX idx_drv_rel_evt_season ON driver_relation_events (career_id, season_year, round)',
      ],
    })

    app.save(events)

    console.log(
      '[REL-01] driver_relations e driver_relation_events criadas (aditivo, sem backfill)',
    )
  },

  (app) => {
    // Down: remove as duas coleções criadas aqui. Nada existente é tocado.
    try {
      app.delete(app.findCollectionByNameOrId('driver_relation_events'))
    } catch (_) {
      /* já ausente */
    }
    try {
      app.delete(app.findCollectionByNameOrId('driver_relations'))
    } catch (_) {
      /* já ausente */
    }
  },
)
