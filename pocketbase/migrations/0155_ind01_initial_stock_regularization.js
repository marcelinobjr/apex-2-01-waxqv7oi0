// pocketbase/migrations/0155_ind01_initial_stock_regularization.js
// APEX 2.01 — IND-01 (v1): NEUTRALIZADA.
//
// Esta migração está registrada como `applied` no banco e NÃO cumpriu o que
// devia: criou zero sobressalentes nas 11 equipes. Causa medida: o filtro
//   `career_id = {:c} && team_id = {:t} && is_installed = false`
// devolveu vazio para todas as equipes, embora houvesse 110 registros com
// `is_installed = false` no banco — filtrar por campo booleano nesta instalação
// não casa, do mesmo jeito que filtrar por campo recém-criado dá "unknown
// field" (ver 0152).
//
// O trabalho foi refeito na 0156, que:
//   - lista só por campos de TEXTO (career_id, team_id) e classifica
//     `is_installed` em memória, com comparação tolerante;
//   - cria as unidades com logs de erro reais, sem falha silenciosa.
//
// O corpo é vazio de propósito: a versão já está registrada como aplicada e o
// arquivo precisa continuar existindo. Rodar 0155 + 0156 em sequência num banco
// novo dá o resultado certo, porque quem cria as peças é a 0156.

migrate(
  (app) => {
    // Intencionalmente vazio. Ver 0156.
  },
  (app) => {
    // Intencionalmente vazio.
  },
)
