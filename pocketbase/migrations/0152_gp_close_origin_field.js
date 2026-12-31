// pocketbase/migrations/0152_gp_close_origin_field.js
// APEX 2.01 — GP-COUNTER-02: NEUTRALIZADA (mantida por histórico).
//
// POR QUE ELA NÃO FAZ MAIS NADA
// -----------------------------
// Esta migração tentou criar `official_close_origin` em season_events com
// `max: 64` e, no mesmo migrate(), marcar os eventos com um filtro que citava o
// campo. Falhou por dois motivos medidos:
//   1. TextField usa `maxSize`, não `max` — o campo nunca foi criado;
//   2. filtrar por campo criado no mesmo migrate() dá "unknown field".
// Ela consta como `applied` no banco mas NÃO cumpriu nenhuma das duas tarefas.
//
// O trabalho foi refeito, na ordem certa e com o padrão homologado da 0127:
//   - 0153 cria o campo (somente schema);
//   - 0154 marca os encerramentos retroativos.
//
// O corpo é vazio de propósito: a versão já está registrada como aplicada e o
// arquivo precisa continuar existindo. Reexecutá-la (num banco novo que aplique
// tudo em sequência) não faz mal nenhum — o campo e a marcação chegam pelas
// 0153 e 0154.

migrate(
  (app) => {
    // Intencionalmente vazio. Ver 0153 e 0154.
  },
  (app) => {
    // Intencionalmente vazio.
  },
)
