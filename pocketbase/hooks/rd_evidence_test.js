// pocketbase/hooks/rd_evidence_test.js
// SONDA REMOVIDA em 27/12/2026. Marcador inerte (nenhum routerAdd) por um ciclo
// de build, porque o pod ainda referenciava o hook apagado.
//
// O QUE ELA PROVOU (fica registrado para não repetir a dúvida):
//  - `season_events.official_closed_at` é REESCRITO pelo servidor em qualquer
//    PATCH: o valor enviado pelo cliente é ignorado. Não dá para preparar um
//    cenário de encerramento pelo cliente.
//  - `rd_projects.created` também é protegido (autodate) — não dá para recuar a
//    data de criação para testar "projeto existia antes do GP".
//  - `industrial_event_close_evidence` só o servidor grava (403 no cliente).
//  - Com a prova real + instante posterior à criação, o laço do gatilho:
//      RESERVED(2 rodadas) -> RESEARCHING(1) -> DESIGNED(0)
//    com DUAS parcelas de $1M debitadas do caixa e dois recibos FINANCE_CONSUME
//    com chave `RD_CONSUME_<carreira>_<projeto>_<ano>_R<n>`.
//  - Reprocessar o mesmo evento NÃO debita de novo (marca RDGP_... existente).
// Apagar no próximo build.
