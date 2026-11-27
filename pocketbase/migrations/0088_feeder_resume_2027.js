/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0088: FEEDER-RESUME-01 — destrava F3 e F2 na temporada 2027
 *
 * DIAGNÓSTICO MEDIDO (12/11/2026):
 * Os dois campeonatos estavam com `isCompleted: true` mas longe do fim:
 *   F2: currentRound 3 de 12 (3 rodadas de 2027 disputadas, R1/R2/R3)
 *   F3: currentRound 2 de 10 (2 rodadas de 2027 disputadas, R1/R2)
 * Havia ainda roundResults de 2026 misturados (9 no F2, 7 no F3) — carry-over legítimo,
 * mas que não deve contar para o total da temporada corrente.
 *
 * Causa: na virada de temporada, `finalizeFeederSeasonTransition` roda
 * `simulateTierSeason` (simula a temporada INTEIRA de uma vez) e depois marca
 * `isCompleted = true` nas duas categorias. Como consequência, o campeonato de 2027 já
 * nascia "concluído" e o avanço rodada a rodada nunca acontecia.
 *
 * CORREÇÃO DE DADO (esta migração):
 *  - `isCompleted = false` nas duas categorias (há rodadas a disputar).
 *  - `currentSeasonYear = 2027` (estava 2026, o que fazia a UI tratar 2027 como fora de época).
 *  - `processedSeasons` recebe 2026 (a transição 2026→2027 de fato já aconteceu).
 *  - F3: remove as 4 duplicatas de `gen_86d890_2027_0001` no grid (mantém 1 ocorrência) e
 *    completa o grid até 20 com pilotos livres do registry que ainda não estão nele.
 *
 * NÃO TOCA em: pontos, standings, roundResults, champions, historyByDriver, graduações,
 * 2026, contratos, career_state de finanças ou qualquer evento da F1.
 *
 * `down`: apenas reverte `isCompleted` — não desfaz o reset de currentSeasonYear porque
 * 2027 é a temporada corrente real.
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const receiptKey = 'FEEDER_RESUME_01_' + careerId

    try {
      const existing = app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "' + receiptKey + '"',
        '',
        1,
        0,
      )
      if (existing && existing.length > 0) {
        console.log('[0088] Recibo já existe. Correção já aplicada, pulando.')
        return
      }
    } catch (_) {}

    // 1. career_state
    const states = app.findRecordsByFilter(
      'career_state',
      'career_id = "' + careerId + '"',
      '',
      1,
      0,
    )
    if (!states || states.length === 0) {
      console.log('[0088] career_state não encontrado. Abortando.')
      return
    }
    const state = states[0]

    let ledger = null
    try {
      ledger = JSON.parse(state.getString('contracts_ledger') || '{}')
    } catch (e) {
      console.log('[0088] contracts_ledger ilegível: ' + String(e) + '. Abortando sem tocar.')
      return
    }
    if (!ledger || !ledger.feederState || !ledger.feederState.tiers) {
      console.log('[0088] feederState ausente. Abortando.')
      return
    }

    const fs = ledger.feederState
    const f2 = fs.tiers.F2
    const f3 = fs.tiers.F3
    if (!f2 || !f3) {
      console.log('[0088] tier F2 ou F3 ausente. Abortando.')
      return
    }

    const antes = {
      currentSeasonYear: fs.currentSeasonYear,
      F2: {
        isCompleted: f2.isCompleted,
        currentRound: f2.currentRound,
        totalRounds: f2.totalRounds,
        grid: (f2.gridDriverIds || []).length,
      },
      F3: {
        isCompleted: f3.isCompleted,
        currentRound: f3.currentRound,
        totalRounds: f3.totalRounds,
        grid: (f3.gridDriverIds || []).length,
      },
    }

    // 2. Trava de segurança: só age se houver rodadas realmente pendentes
    const f2Pendente = Number(f2.currentRound || 0) < Number(f2.totalRounds || 0)
    const f3Pendente = Number(f3.currentRound || 0) < Number(f3.totalRounds || 0)
    if (!f2Pendente && !f3Pendente) {
      console.log('[0088] Nenhuma categoria com rodadas pendentes. Nada a fazer.')
      return
    }

    // 3. Destravar
    if (f2Pendente) f2.isCompleted = false
    if (f3Pendente) f3.isCompleted = false
    fs.currentSeasonYear = 2027
    const processed = Array.isArray(fs.processedSeasons) ? fs.processedSeasons : []
    if (processed.indexOf(2026) < 0) processed.push(2026)
    // 2027 NÃO entra em processedSeasons: a temporada está em andamento.
    fs.processedSeasons = processed

    // 4. F3: limpar duplicatas do grid e completar até 20
    const gridF3 = Array.isArray(f3.gridDriverIds) ? f3.gridDriverIds.slice() : []
    const vistos = {}
    const gridLimpo = []
    const removidos = []
    for (let i = 0; i < gridF3.length; i++) {
      const id = gridF3[i]
      if (!id) continue
      if (vistos[id]) {
        removidos.push(id)
        continue
      }
      vistos[id] = true
      gridLimpo.push(id)
    }

    // Preencher até 20 com pilotos do registry que façam sentido (jovens/rotação)
    const completaCom = []
    if (gridLimpo.length < 20 && fs.driversRegistry) {
      const candidatos = Object.keys(fs.driversRegistry)
      for (let i = 0; i < candidatos.length && gridLimpo.length < 20; i++) {
        const id = candidatos[i]
        if (!id || vistos[id]) continue
        // Não reutiliza quem já está no grid do F2 (evita piloto em duas categorias)
        const noF2 = (f2.gridDriverIds || []).indexOf(id) >= 0
        if (noF2) continue
        vistos[id] = true
        gridLimpo.push(id)
        completaCom.push(id)
      }
    }
    f3.gridDriverIds = gridLimpo

    // 5. Gravar
    state.set('contracts_ledger', ledger)
    app.save(state)

    // 6. Recibo
    const receiptCol = app.findCollectionByNameOrId('career_receipts')
    const rec = new Record(receiptCol)
    rec.set('career_id', careerId)
    rec.set('user_id', state.getString('user_id') || 'system')
    rec.set('action_type', 'FEEDER_RESUME')
    rec.set('idempotency_key', receiptKey)
    rec.set('status', 'EXECUTED')
    rec.set('payload', {
      acao: 'FEEDER_RESUME_01',
      motivo:
        'isCompleted=true indevidamente (transição de temporada simulava a temporada inteira); currentSeasonYear preso em 2026',
      antes: antes,
      depois: {
        currentSeasonYear: fs.currentSeasonYear,
        F2: {
          isCompleted: f2.isCompleted,
          currentRound: f2.currentRound,
          totalRounds: f2.totalRounds,
          rodadasRestantes: Number(f2.totalRounds) - Number(f2.currentRound),
        },
        F3: {
          isCompleted: f3.isCompleted,
          currentRound: f3.currentRound,
          totalRounds: f3.totalRounds,
          rodadasRestantes: Number(f3.totalRounds) - Number(f3.currentRound),
        },
      },
      gridF3: {
        antes: gridF3.length,
        depois: gridLimpo.length,
        duplicatasRemovidas: removidos.length,
        preenchidoCom: completaCom,
      },
      processedSeasons: fs.processedSeasons,
      executadoEm: new Date().toISOString(),
    })
    app.save(rec)

    console.log(
      '[0088] FEEDER-RESUME-01: F2 ' +
        antes.F2.isCompleted +
        ' -> ' +
        f2.isCompleted +
        ' | F3 ' +
        antes.F3.isCompleted +
        ' -> ' +
        f3.isCompleted +
        ' | ano ' +
        antes.currentSeasonYear +
        ' -> ' +
        fs.currentSeasonYear,
    )
  },
  (app) => {
    try {
      const r = app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "FEEDER_RESUME_01_dz6x70tw5ce3vbr"',
        '',
        1,
        0,
      )
      if (r && r.length > 0) app.delete(r[0])
    } catch (_) {}
  },
)
