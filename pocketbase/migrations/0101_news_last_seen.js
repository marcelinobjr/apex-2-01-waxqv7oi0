/// <reference path="../pb_data/types.d.ts" />
/**
 * 0101_news_last_seen.js — NEWS-AUTO-01 (13/11/2026)
 *
 * O que faz: adiciona `news_last_seen_at` em `career_state`.
 *
 * Para quê: a bolinha vermelha do menu precisa saber o que o jogador JÁ VIU.
 * Sem esse campo não há como distinguir "notícia nova" de "notícia histórica".
 *
 * Por que um campo e não uma tabela nova: a marca é por carreira+usuário, e
 * `career_state` já é única por carreira. Uma tabela só para um timestamp
 * adicionaria escrita e índice sem ganho.
 *
 * Impacto: aditivo, nenhum dado existente é alterado. Sem marca de leitura, o
 * app trata tudo como já visto (não acende bolinha em carreira antiga).
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('career_state')
    if (!col.fields.getByName('news_last_seen_at')) {
      col.fields.add(new DateField({ name: 'news_last_seen_at', required: false }))
      app.save(col)
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('career_state')
    if (col.fields.getByName('news_last_seen_at')) {
      col.fields.removeByName('news_last_seen_at')
      app.save(col)
    }
  },
)
