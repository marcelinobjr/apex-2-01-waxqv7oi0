// pocketbase/hooks/qa_apex21_gestao_fixture.js
//
// ROTA DE FIXTURE DESATIVADA.
//
// Esta rota existiu apenas para semear P&D e obra em uma carreira de teste e
// provar que a agenda de gestão da Central de Carreira data esses compromissos
// no calendário real da temporada. O teste foi executado com sucesso:
//   · P&D pronto        -> 20/05/2026 (hoje)
//   · P&D previsto      -> 14/06/2026 (3 rodadas à frente)
//   · Obra da fábrica   -> 28/06/2026 (5 rodadas à frente)
//   · Contratos         -> 16/08/2026 (última rodada da temporada)
//
// O arquivo permanece sem `routerAdd` porque apagá-lo quebrava o estágio
// `integrations` do QA ("file not found on pod") até o pod sincronizar.
// Nenhuma rota é registrada, nada pode ser chamado.
//
// Pode ser apagado quando o pod sincronizar a árvore do repositório.
