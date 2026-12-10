/// <reference path="../pb_data/types.d.ts" />

/**
 * 0139 — RD-V2-M1C-C: proteção server-side dos projetos V2.
 *
 * O PROBLEMA: `rd_projects.updateRule` deixa o dono escrever o próprio registro.
 * Por PATCH direto na API o cliente muda `rounds_remaining`, `spent_cash`,
 * `status_canonical`, `rd_engine` ou `result_detail`, contornando o controle
 * transacional inteiro.
 *
 * POR QUE NÃO FECHAR A RLS AQUI: o consumidor legado
 * (`src/services/teamManagement.ts`) faz `pb.collection('rd_projects').update()`
 * do CLIENTE para decrementar `rounds_remaining` ao fechar o GP. Fechar a regra
 * da coleção quebraria o jogo em produção no mesmo deploy. A missão proíbe
 * bloquear o legado antes de substituir o caminho dele.
 *
 * A PROTEÇÃO ENTÃO É SELETIVA, POR DISCRIMINADOR, no hook
 * `rd_m1c_c_protect.js`:
 *   - projeto `v2`  -> NENHUMA escrita de usuário é aceita; só o servidor
 *                      (processador, hooks com actAs admin) grava. O legado não
 *                      o toca, e o cliente não o manipula.
 *   - projeto `legacy` -> escrita de usuário continua liberada nos campos de
 *                      progresso, EXATAMENTE como hoje (nada quebra), mas
 *                      `rd_engine` e os campos financeiros ficam travados.
 *   - `rd_engine` -> não pode ser trocado por usuário em NENHUM sentido:
 *                      `legacy -> v2` seria ativar V2 num projeto histórico sem
 *                      migração financeira; `v2 -> legacy` seria escapar do
 *                      processador e voltar ao caminho antigo.
 *
 * Esta migração só acrescenta o índice do discriminador. O bloqueio real está
 * no hook, atrás da flag RD_V2_PROJECTS_LOCKED (desligada por padrão).
 */
migrate(
  (app) => {
    const projCol = app.findCollectionByNameOrId('rd_projects')
    try {
      projCol.indexes = [
        'CREATE INDEX idx_rd_proj_career ON rd_projects (career_id)',
        'CREATE INDEX idx_rd_proj_status ON rd_projects (career_id, status)',
        'CREATE INDEX idx_rd_proj_engine ON rd_projects (rd_engine)',
      ]
      app.save(projCol)
    } catch (e) {
      console.log('0139: índice do discriminador — ' + e)
    }

    // Garante que todo projeto tem discriminador. Os que já existem são
    // 'legacy' (migração 0138). Nada é migrado financeiramente.
    const semEngine = app.findRecordsByFilter('rd_projects', "rd_engine = ''", '', 2000, 0)
    for (const p of semEngine) {
      p.set('rd_engine', 'legacy')
      app.save(p)
    }
    console.log('0139: ' + semEngine.length + ' projeto(s) sem discriminador marcados como legacy.')
  },
  (app) => {
    try {
      const projCol = app.findCollectionByNameOrId('rd_projects')
      projCol.indexes = [
        'CREATE INDEX idx_rd_proj_career ON rd_projects (career_id)',
        'CREATE INDEX idx_rd_proj_status ON rd_projects (career_id, status)',
      ]
      app.save(projCol)
    } catch (_) {}
  },
)
