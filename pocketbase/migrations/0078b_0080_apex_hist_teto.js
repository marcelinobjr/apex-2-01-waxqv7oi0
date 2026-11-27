/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0079: APEX-HIST-TETO-01 — Aplica o teto de histórico nas peças.
 *
 * DESCOBERTA (11/11/2026, medido):
 *   O hook `qualifying_wear_batch.js` já tinha o teto de 40 eventos
 *   (SAVE-PERF-03), mas gravava o agregado em `comp.set('usage_rollup', ...)`
 *   enquanto o campo real da coleção é `usage_history_rollup`. O `set` num campo
 *   inexistente falhava dentro de um try/catch silencioso e o teto nunca era
 *   aplicado — o array crescia sem limite.
 *
 *   Medição antes desta migração:
 *     253 peças instaladas, 825.301 entradas, 2.751 KB de usage_history
 *     média de 3.262 entradas por peça
 *
 * O QUE FAZ:
 *   1. Para cada peça com mais de LIMITE entradas: acumula o excedente
 *      (mais antigo) em `usage_history_rollup` e mantém as LIMITE mais recentes.
 *   2. O agregado guarda: total de eventos descontados, km total, desgaste total,
 *      contagem por tipo de sessão, primeira e última sessão.
 *   3. Nada de `condition_pct` ou `mileage_km` é tocado — o desgaste atual da peça
 *      permanece exatamente como está.
 *
 * NADA É PERDIDO: os 40 eventos recentes continuam disponíveis (é o que a tela
 * de telemetria mostra), e o passado vira número no agregado, não em detalhe.
 * A informação de carreira — quanto a peça rodou e quanto desgastou — sobrevive.
 *
 * Processamento em lotes de 50 peças para não estourar timeout.
 */

migrate(
  (app) => {
    const LIMITE = 40
    const LOTE = 50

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

    let lidas = 0
    let podadas = 0
    let entradasRemovidas = 0
    let bytesAntes = 0
    let bytesDepois = 0
    const carreiras = {}

    let offset = 0
    for (;;) {
      let lote = []
      try {
        lote = app.findRecordsByFilter('car_components', '', 'id', LOTE, offset)
      } catch (err) {
        console.log('[0079] erro ao listar peças: ' + err)
        break
      }
      if (!lote || lote.length === 0) break
      offset += lote.length
      lidas += lote.length

      for (const comp of lote) {
        const hist = normaliza(comp.get('usage_history'))
        if (!Array.isArray(hist) || hist.length === 0) continue

        let tam = 0
        try {
          tam = JSON.stringify(hist).length
        } catch (_) {
          tam = 0
        }
        bytesAntes += tam

        if (hist.length <= LIMITE) {
          bytesDepois += tam
          continue
        }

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

        try {
          comp.set('usage_history', mantidas)
          comp.set('usage_history_rollup', rollup)
          app.save(comp)
          podadas += 1
          entradasRemovidas += excedente
          let tam2 = 0
          try {
            tam2 = JSON.stringify(mantidas).length
          } catch (_) {
            tam2 = 0
          }
          bytesDepois += tam2

          const cid = comp.getString('career_id') || '(sem carreira)'
          if (!carreiras[cid]) carreiras[cid] = { pecas: 0, entradas: 0 }
          carreiras[cid].pecas += 1
          carreiras[cid].entradas += excedente
        } catch (err) {
          console.log('[0079] falha ao podar peça ' + comp.id + ': ' + err)
          bytesDepois += tam
        }
      }
    }

    let receitas = 0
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
        rec.set('idempotency_key', 'USAGE_HISTORY_CAP_01_' + cid)
        rec.set('status', 'EXECUTED')
        rec.set('payload', {
          action: 'APEX-HIST-TETO-01',
          limitePorPeca: LIMITE,
          pecasPodadas: carreiras[cid].pecas,
          entradasDescontadas: carreiras[cid].entradas,
          executadoEm: new Date().toISOString(),
        })
        app.save(rec)
        receitas += 1
      } catch (err) {
        console.log('[0079] recibo não gravado para ' + cid + ': ' + err)
      }
    }

    console.log(
      '[0079] HIST-TETO concluído. Peças lidas: ' +
        lidas +
        ' | podadas: ' +
        podadas +
        ' | entradas descontadas: ' +
        entradasRemovidas +
        ' | ' +
        Math.round((bytesAntes - bytesDepois) / 1024) +
        ' KB liberados | recibos: ' +
        receitas,
    )
  },
  (app) => {
    // Sem reversão: o detalhe descontado virou agregado. O desgaste atual das
    // peças (condition_pct / mileage_km) NÃO foi alterado e é a fonte de verdade.
    console.log('[0079] down: no-op. O agregado substituiu o detalhe antigo de propósito.')
  },
)
