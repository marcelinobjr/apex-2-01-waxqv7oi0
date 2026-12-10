/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — migração 0143
 * ESTRUTURA EXPLÍCITA DE CONCLUSÃO DA PESQUISA x CONGELAMENTO ANUAL
 *
 * MOTIVO: o processador por GP precisava registrar QUANDO a pesquisa terminou e
 * QUANDO o ano congelou, porque são momentos diferentes:
 *
 *   GP 18  pesquisa concluída (100%, reserva zerada, capacidade liberada)
 *   GP 24  congelamento definitivo
 *
 * Os campos `research_completed_after_gp`, `research_completed_at` e
 * `frozen_after_gp` eram escritos pelo hook, mas NÃO existiam na coleção. O
 * PocketBase descarta campo desconhecido em silêncio — o dado sumia e o teste
 * lia `frozen_after_gp = 0` como se nunca tivesse congelado. Esta migração cria
 * a estrutura que faltava.
 *
 * Não altera nenhum campo existente, nenhum parâmetro matemático ou financeiro.
 * `state` continua texto livre; o valor `RESEARCH_COMPLETE` é usado de forma
 * explícita e documentada.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('rd_annual_projects')

    // Rodada em que a PESQUISA atingiu 100% (não é o congelamento)
    col.fields.add(
      new NumberField({
        name: 'research_completed_after_gp',
        required: false,
        onlyInt: true,
        min: 0,
        max: 100,
      }),
    )

    // Momento em que a pesquisa foi concluída
    col.fields.add(new DateField({ name: 'research_completed_at', required: false }))

    // Rodada do ÚLTIMO GP oficial, quando o ano foi congelado
    col.fields.add(
      new NumberField({
        name: 'frozen_after_gp',
        required: false,
        onlyInt: true,
        min: 0,
        max: 100,
      }),
    )

    return app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('rd_annual_projects')
    try {
      col.fields.removeByName('research_completed_after_gp')
    } catch (_) {}
    try {
      col.fields.removeByName('research_completed_at')
    } catch (_) {}
    try {
      col.fields.removeByName('frozen_after_gp')
    } catch (_) {}
    return app.save(col)
  },
)
