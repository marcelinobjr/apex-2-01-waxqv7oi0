/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0076: REPLAY-MOVE-ABORT-01 — Marcador de cancelamento.
 *
 * A tentativa de mover `results.replay` para uma coleção própria (season_replays)
 * foi ABORTADA em 11/11/2026 por decisão do dono do produto: a cópia de replays
 * de até 251 KB não cabe na janela de execução da migração e estourou o timeout
 * duas vezes, deixando o registro desta versão pendente na instância.
 *
 * Esta migração NÃO ALTERA NADA. Existe apenas para fechar o registro pendente
 * da versão 0076 e liberar a fila de deploy para a 0077.
 *
 * Estado real após o cancelamento:
 * - `season_replays` NÃO existe.
 * - NENHUM replay foi movido: continuam em `season_events.results.replay`.
 * - Nenhum dado foi perdido.
 *
 * Quando o replay for tratado, será por rota custom em lotes pequenos, com
 * migração nova — não nesta versão.
 */

migrate(
  (app) => {
    console.log('[0076] REPLAY-MOVE-ABORT-01 — migração cancelada, nada a fazer.')
  },
  (app) => {
    console.log('[0076] down no-op.')
  },
)
