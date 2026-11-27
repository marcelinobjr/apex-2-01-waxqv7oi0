/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0080: APEX-HIST-TETO-02 — Completa o teto de histórico das peças.
 *
 * A migração 0079 aplicou o teto de 40 entradas, mas não alcançou todas as 253
 * peças na janela de execução (medido depois dela: ainda 33.857 entradas,
 * média de 134 por peça, contra 40 esperados).
 *
 * Esta migração repete a operação para as peças que ficaram acima do limite.
 * É idempotente: peça com 40 entradas ou menos é pulada sem alteração.
 *
 * Nada de `condition_pct` / `mileage_km` é tocado. O excedente vira agregado
 * em `usage_history_rollup` (eventos descontados, km total, desgaste total,
 * contagem por tipo, primeira e última sessão).
 *
 * Trabalha em lotes maiores e valida no final quantas peças ainda estão acima.
 */

migrate(
  (app) => {
    const LIMITE = 40
    const LOTE = 40

    function normaliza(raw) {
      if (!raw) return []
      if (typeof raw === 'string') {
        try {
          return JSON.parse(raw)
        } catch (_) {
          return []
        }
      }
      return raw
    }

    function normalizaObj(raw) {
      if (!raw) return {}
      if (typeof raw === 'string') {
        try {
          return JSON.parse(raw)
        } catch (_) {
          return {}
        }
      }
      if (typeof raw === 'object') return raw
      return {}
    }

    let podadas = 0
    let entradasRemovidas = 0
    let bytesLiberados = 0
    let aindaAcima = 0
    let maiorRestante = 0
    let processadas = 0
    const carreiras = {}

    let offset = 0
    for (;;) {
      let lote = []
      try {
        lote = app.findRecordsByFilter('car_components', '', 'id', LOTE, offset)
      } catch (err) {
        console.log('[0080] erro ao listar peças: ' + err)
        break
      }
      if (!lote || lote.length === 0) break
      offset += lote.length

      for (const comp of lote) {
        processadas += 1
        const hist = normaliza(comp.get('usage_history'))
        if (!Array.isArray(hist)) continue

        if (hist.length <= LIMITE) continue

        const excedente = hist.length - LIMITE
        const descartadas = hist.slice(0, excedente)
        const mantidas = hist.slice(excedente)

        const prev = normalizaObj(comp.get('usage_history_rollup'))
        const rollup = {
          eventos_descontados: Number(prev.eventos_descontados) || 0,
          km_total: Number(prev.km_total) || 0,
          desgaste_total_pct: Number(prev.desgaste_total_pct) || 0,
          sessoes_por_tipo: Object.assign({}, prev.sessoes_por_tipo || {}),
          primeira_sessao: prev.primeira_sessao || null,
          ultima_sessao: prev.ultima_sessao || null,
        }

        for (const d of descartadas) {
          if (!d || typeof d !== 'object') continue
          rollup.eventos_descontados += 1
          const km = Number(d.distanceKm) || 0
          const dg = Number(d.wearDeltaPct) || 0
          rollup.km_total = Math.round((rollup.km_total + km) * 10) / 10
          rollup.desgaste_total_pct = Math.round((rollup.desgaste_total_pct + dg) * 10) / 10
          const tipo = d.sessionType || 'OUTRO'
          rollup.sessoes_por_tipo[tipo] = (rollup.sessoes_por_tipo[tipo] || 0) + 1
          if (!rollup.primeira_sessao && d.timestamp) rollup.primeira_sessao = d.timestamp
          if (d.timestamp) rollup.ultima_sessao = d.timestamp
        }

        let tamAntes = 0
        let tamDepois = 0
        try {
          tamAntes = JSON.stringify(hist).length
          tamDepois = JSON.stringify(mantidas).length
        } catch (_) {}

        try {
          comp.set('usage_history', mantidas)
          comp.set('usage_history_rollup', rollup)
          app.save(comp)
          podadas += 1
          entradasRemovidas += excedente
          bytesLiberados += tamAntes - tamDepois

          const cid = comp.getString('career_id') || '(sem carreira)'
          if (!carreiras[cid]) carreiras[cid] = { pecas: 0, entradas: 0 }
          carreiras[cid].pecas += 1
          carreiras[cid].entradas += excedente
        } catch (err) {
          console.log('[0080] falha ao podar peça ' + comp.id + ': ' + err)
        }
      }
    }

    // Conferência final: quantas peças continuam acima do limite?
    offset = 0
    for (;;) {
      let lote = []
      try {
        lote = app.findRecordsByFilter('car_components', '', 'id', LOTE, offset)
      } catch (_) {
        break
      }
      if (!lote || lote.length === 0) break
      offset += lote.length
      for (const comp of lote) {
        const h = normaliza(comp.get('usage_history'))
        if (Array.isArray(h) && h.length > LIMITE) {
          aindaAcima += 1
          if (h.length > maiorRestante) maiorRestante = h.length
        }
      }
    }

    for (const cid of Object.keys(carreiras)) {
      try {
        let dono = ''
        try {
          dono = app.findRecordById('careers', cid).getString('user_id')
        } catch (_) {}
        const col = app.findCollectionByNameOrId('career_receipts')
        const rec = new Record(col)
        rec.set('career_id', cid)
        rec.set('user_id', dono)
        rec.set('action_type', 'USAGE_HISTORY_CAP')
        rec.set('idempotency_key', 'USAGE_HISTORY_CAP_02_' + cid)
        rec.set('status', 'EXECUTED')
        rec.set('payload', {
          action: 'APEX-HIST-TETO-02',
          limitePorPeca: LIMITE,
          pecasPodadas: carreiras[cid].pecas,
          entradasDescontadas: carreiras[cid].entradas,
          executadoEm: new Date().toISOString(),
        })
        app.save(rec)
      } catch (_) {}
    }

    console.log(
      '[0080] HIST-TETO-02. Peças processadas: ' +
        processadas +
        ' | podadas agora: ' +
        podadas +
        ' | entradas descontadas: ' +
        entradasRemovidas +
        ' | ' +
        Math.round(bytesLiberados / 1024) +
        ' KB liberados | peças AINDA acima de ' +
        LIMITE +
        ': ' +
        aindaAcima +
        ' (maior: ' +
        maiorRestante +
        ')',
    )
  },
  (app) => {
    console.log('[0080] down: no-op. O agregado substituiu o detalhe antigo de propósito.')
  },
)
