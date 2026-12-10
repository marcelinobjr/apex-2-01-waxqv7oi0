/// <reference path="../pb_data/types.d.ts" />

/**
 * 0138 — RD-V2-M1C-B: processamento oficial da pesquisa por GP.
 *
 * Três coisas nascem aqui:
 *
 * 1. `rd_gp_processing_marks` — o registro de idempotência do processamento.
 *    Chave determinística por (carreira, equipe, temporada, evento, projeto):
 *    um projeto só avança UMA vez por GP oficial. Reprocessar não avança de novo,
 *    e projeto criado DEPOIS do encerramento não recebe progresso retroativo
 *    (porque o processamento só ocorre na janela do GP, e a marca registra o
 *    instante do encerramento aceito).
 *
 * 2. `rd_projects.rd_engine` — o DISCRIMINADOR server-side entre projeto legado
 *    e projeto V2. Não é inferido do nome nem do estado: é um campo gravado.
 *      'legacy' = projeto anterior ao V2 (teamManagement.ts faz o decremento)
 *      'v2'     = projeto criado pelo pipeline V2 (só o processador avança)
 *    O processador V2 IGNORA qualquer projeto marcado 'legacy' e vice-versa,
 *    então o mesmo projeto nunca é avançado pelos dois caminhos.
 *
 * 3. RLS fechada: o cliente não cria nem altera marca de processamento nem
 *    escreve o discriminador. Só o servidor (hook, com actAs admin) grava.
 *
 * A ativação fica DESLIGADA por padrão (`RD_V2_GP_PROCESSING_ENABLED`).
 * Nada é migrado e nenhuma carreira real é tocada por esta migração.
 */
migrate(
  (app) => {
    // ---------------- coleção de marcas ----------------
    let marks
    try {
      marks = app.findCollectionByNameOrId('rd_gp_processing_marks')
    } catch (_) {
      marks = new Collection({
        name: 'rd_gp_processing_marks',
        type: 'base',
      })
    }

    if (!marks.fields.getByName('career_id')) {
      marks.fields.add(
        new RelationField({
          name: 'career_id',
          collectionId: app.findCollectionByNameOrId('careers').id,
          maxSelect: 1,
          required: true,
          cascadeDelete: true,
        }),
      )
    }
    if (!marks.fields.getByName('user_id')) {
      marks.fields.add(
        new RelationField({
          name: 'user_id',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
          required: true,
        }),
      )
    }
    const textos = [
      { name: 'season_id', max: 0, required: true },
      { name: 'event_id', max: 0, required: true },
      { name: 'gp_id', max: 0, required: false },
      { name: 'team_id', max: 0, required: true },
      { name: 'project_id', max: 0, required: true },
      // a chave determinística — o coração da idempotência
      { name: 'processing_key', max: 0, required: true },
      { name: 'engine', max: 20, required: false },
    ]
    for (let i = 0; i < textos.length; i++) {
      const t = textos[i]
      if (!marks.fields.getByName(t.name)) {
        marks.fields.add(new TextField({ name: t.name, max: t.max, required: t.required }))
      }
    }
    const numeros = ['season_year', 'round', 'installment', 'rounds_before', 'rounds_after']
    for (let i = 0; i < numeros.length; i++) {
      if (!marks.fields.getByName(numeros[i])) {
        marks.fields.add(new NumberField({ name: numeros[i], onlyInt: false }))
      }
    }
    if (!marks.fields.getByName('official_closed_at')) {
      marks.fields.add(new DateField({ name: 'official_closed_at' }))
    }
    if (!marks.fields.getByName('processed_at')) {
      marks.fields.add(new DateField({ name: 'processed_at' }))
    }
    if (!marks.fields.getByName('status')) {
      marks.fields.add(
        new SelectField({
          name: 'status',
          values: ['PROCESSED', 'ROLLED_BACK', 'RECOVERED'],
          maxSelect: 1,
        }),
      )
    }
    if (!marks.fields.getByName('evidence_source')) {
      marks.fields.add(new TextField({ name: 'evidence_source', max: 80 }))
    }

    // RLS: leitura só do dono; escrita SOMENTE servidor (nenhuma regra de
    // create/update/delete para cliente).
    marks.listRule = "user_id = @request.auth.id || @request.auth.role = 'SUPERADMIN'"
    marks.viewRule = "user_id = @request.auth.id || @request.auth.role = 'SUPERADMIN'"
    marks.createRule = null
    marks.updateRule = null
    marks.deleteRule = null

    app.save(marks)

    // índice único: a idempotência em nível de banco, não só de código
    try {
      marks.indexes = [
        'CREATE UNIQUE INDEX idx_rd_gp_processing_key ON rd_gp_processing_marks (processing_key)',
      ]
      app.save(marks)
    } catch (e) {
      console.log('0138: índice único pode já existir — ' + e)
    }

    // ---------------- discriminador nos projetos ----------------
    const projCol = app.findCollectionByNameOrId('rd_projects')
    if (!projCol.fields.getByName('rd_engine')) {
      projCol.fields.add(
        new SelectField({
          name: 'rd_engine',
          values: ['legacy', 'v2'],
          maxSelect: 1,
        }),
      )
      app.save(projCol)
    }

    // Backfill CONSERVADOR: todo projeto existente é marcado 'legacy'.
    // Nada muda de comportamento — o decremento antigo continua mandando neles,
    // e o processador V2 os ignora por construção. Esta migração NÃO ativa o V2
    // em projeto algum.
    const existentes = app.findRecordsByFilter('rd_projects', "rd_engine = ''", '', 2000, 0)
    for (const p of existentes) {
      p.set('rd_engine', 'legacy')
      app.save(p)
    }
    console.log('0138: ' + existentes.length + ' projeto(s) existentes marcados como legacy.')

    console.log('0138: RD-V2-M1C-B aplicado (processamento desligado por padrão).')
  },
  (app) => {
    try {
      const marks = app.findCollectionByNameOrId('rd_gp_processing_marks')
      app.delete(marks)
    } catch (_) {}
    try {
      const projCol = app.findCollectionByNameOrId('rd_projects')
      const campo = projCol.fields.getByName('rd_engine')
      if (campo) {
        projCol.fields.removeById(campo.id)
        app.save(projCol)
      }
    } catch (_) {}
  },
)
