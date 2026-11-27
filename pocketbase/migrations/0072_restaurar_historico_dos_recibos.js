// pocketbase/migrations/0072_restaurar_historico_dos_recibos.js
// APEX-PERF-03 — RECUPERAÇÃO do usage_history a partir dos recibos.
//
// CONTEXTO DO ERRO (assumido e documentado):
//   A migração 0070 (poda) leu `usage_history` como se fosse uma lista de
//   eventos, mas o JSVM entrega o campo JSON como ARRAY DE BYTES (1 elemento
//   por byte). Ela cortou "os últimos 40 elementos" = os últimos 40 BYTES,
//   deixando um fragmento JSON inválido como histórico.
//
// O QUE ESTA MIGRAÇÃO FAZ:
//   Reconstrói o histórico REAL a partir de `career_receipts`, que guarda cada
//   gravação de desgaste com o componente, a sessão, a quilometragem e o
//   desgaste. Os recibos foram preservados intactos.
//
//   - 1.815 COMPONENT_USAGE_RECORDED
//   -   707 AERO_USAGE_RECORDED
//   -   365 ENGINE_USAGE_RECORDED
//   -     6 QUALI_COMPONENT_WEAR_BATCH_RECORDED (com appliedSummary)
//
//   Para cada componente: junta os eventos dos recibos, ordena por data, mantém
//   os 40 mais recentes (a janela aprovada pelo dono) e grava no formato que o
//   jogo espera: array de OBJETOS (sessionType, round, distanceKm, wearDeltaPct,
//   conditionBeforePct, conditionAfterPct, timestamp).
//
//   Recalcula também o agregado `usage_history_rollup` com números VERDADEIROS:
//   km totais, desgaste total, sessões por tipo, primeira e última sessão.
//
// NÃO TOCA EM: condition_pct, mileage_km, installation_history.
// Idempotente: se o componente já tem histórico de objetos válidos, é ignorado.

const LIMITE = 40

migrate(
  (app) => {
    // ---------- Decodificador de campo JSON do JSVM ----------
    // O JSVM entrega JSON como array de bytes; aqui devolvemos o objeto real.
    function decodifica(v) {
      try {
        if (v === null || v === undefined) return null
        if (typeof v === 'string') {
          const t = v.trim()
          if (t.charAt(0) === '[' || t.charAt(0) === '{') {
            try {
              return JSON.parse(t)
            } catch (_) {
              return v
            }
          }
          return v
        }
        if (Array.isArray(v)) {
          // array de bytes -> texto -> JSON (até 3 camadas)
          let atual = v
          for (let camada = 0; camada < 3; camada++) {
            if (!Array.isArray(atual) || atual.length === 0) break
            if (typeof atual[0] !== 'number') break
            let s = ''
            for (let i = 0; i < atual.length; i++) s += String.fromCharCode(Number(atual[i]) & 0xff)
            let parsed
            try {
              parsed = JSON.parse(s)
            } catch (_) {
              return s
            }
            atual = parsed
            if (atual !== null && typeof atual === 'object') return atual
          }
          return atual
        }
        return v
      } catch (_) {
        return null
      }
    }

    // Histórico válido = array de objetos com sessionType/timestamp
    function historicoValido(uh) {
      if (!Array.isArray(uh) || uh.length === 0) return false
      const p = uh[0]
      return p !== null && typeof p === 'object' && !Array.isArray(p)
    }

    // ---------- 1. Ler todos os recibos de uso ----------
    const TIPOS = [
      'COMPONENT_USAGE_RECORDED',
      'AERO_USAGE_RECORDED',
      'ENGINE_USAGE_RECORDED',
      'QUALI_COMPONENT_WEAR_BATCH_RECORDED',
    ]

    const eventosPorComponente = {}
    let recibosLidos = 0
    let eventosExtraidos = 0

    for (const tipo of TIPOS) {
      let lote = []
      let offset = 0
      const TAM = 500
      for (;;) {
        try {
          lote = app.findRecordsByFilter(
            'career_receipts',
            "action_type = '" + tipo + "'",
            'created',
            TAM,
            offset,
          )
        } catch (e) {
          console.log('[0072] erro ao listar recibos ' + tipo + ': ' + e)
          break
        }
        if (!lote || lote.length === 0) break
        offset += lote.length

        for (const r of lote) {
          recibosLidos++
          const p = decodifica(r.get('payload'))
          if (!p || typeof p !== 'object') continue

          // Formato em lote: appliedSummary[] com vários componentes
          if (Array.isArray(p.appliedSummary)) {
            const quando = p.timestamp || r.getString('created')
            const sessao = p.sessionCode || 'QUALIFYING'
            for (const item of p.appliedSummary) {
              const cid = item.component_id || item.componentId
              if (!cid) continue
              if (!eventosPorComponente[cid]) eventosPorComponente[cid] = []
              eventosPorComponente[cid].push({
                sessionType: sessao,
                round: item.round || p.round || 0,
                circuitId: item.circuit_id || p.circuitId || '',
                trackName: item.track_name || p.trackName || '',
                distanceKm: Number(item.mileage_delta) || 0,
                wearDeltaPct: Number(item.wear_delta) || 0,
                conditionBeforePct: Number(item.condition_before) || 0,
                conditionAfterPct: Number(item.condition_after) || 0,
                timestamp: quando,
              })
              eventosExtraidos++
            }
            continue
          }

          // Formato individual
          const cid = p.componentId || p.component_id
          if (!cid) continue
          if (!eventosPorComponente[cid]) eventosPorComponente[cid] = []
          eventosPorComponente[cid].push({
            sessionType: p.sessionType || p.session_type || 'FP',
            round: Number(p.round) || Number(p.eventRound) || 0,
            circuitId: p.circuitId || p.circuit_id || '',
            trackName: p.trackName || p.track_name || '',
            distanceKm: Number(p.distanceKm || p.distance_km || p.mileageDelta) || 0,
            wearDeltaPct: Number(p.wearDelta || p.wear_delta) || 0,
            conditionBeforePct: Number(p.conditionBefore || p.condition_before) || 0,
            conditionAfterPct: Number(p.conditionAfter || p.condition_after) || 0,
            timestamp: p.timestamp || r.getString('created'),
          })
          eventosExtraidos++
        }
      }
    }

    console.log(
      '[0072] recibos lidos: ' +
        recibosLidos +
        ' | eventos extraidos: ' +
        eventosExtraidos +
        ' | componentes com eventos: ' +
        Object.keys(eventosPorComponente).length,
    )

    // ---------- 2. Reconstruir usage_history por componente ----------
    let restaurados = 0
    let jaOk = 0
    let semEventos = 0
    let offset = 0
    const TAM = 200

    for (;;) {
      let lote = []
      try {
        lote = app.findRecordsByFilter('car_components', '', 'id', TAM, offset)
      } catch (e) {
        console.log('[0072] erro ao listar componentes: ' + e)
        break
      }
      if (!lote || lote.length === 0) break
      offset += lote.length

      for (const comp of lote) {
        const atual = decodifica(comp.get('usage_history'))
        if (historicoValido(atual)) {
          jaOk++
          continue
        }

        const eventos = eventosPorComponente[comp.id]
        if (!eventos || eventos.length === 0) {
          semEventos++
          continue
        }

        // Ordena por data (string ISO ordena corretamente) e mantém os 40 últimos
        eventos.sort(function (a, b) {
          return String(a.timestamp) < String(b.timestamp) ? -1 : 1
        })
        const janela = eventos.slice(-LIMITE)

        // Agregado com números REAIS, calculado sobre TODOS os eventos recuperados
        let km = 0
        let desgaste = 0
        const porTipo = {}
        for (const ev of eventos) {
          km += ev.distanceKm
          desgaste += ev.wearDeltaPct
          const t = ev.sessionType || 'FP'
          porTipo[t] = (porTipo[t] || 0) + 1
        }

        comp.set('usage_history', janela)
        comp.set('usage_history_rollup', {
          total_eventos: eventos.length,
          eventos_arquivados: Math.max(0, eventos.length - janela.length),
          total_km: Math.round(km * 10) / 10,
          total_desgaste_pct: Math.round(desgaste * 100) / 100,
          sessoes_por_tipo: porTipo,
          primeira_sessao: eventos.length > 0 ? eventos[0].timestamp : null,
          ultima_sessao: eventos.length > 0 ? eventos[eventos.length - 1].timestamp : null,
          limite_janela: LIMITE,
          recuperado_de: 'career_receipts',
          restaurado_em: new Date().toISOString(),
        })
        app.save(comp)
        restaurados++
      }
    }

    console.log(
      '[0072] restaurados: ' +
        restaurados +
        ' | ja estavam ok: ' +
        jaOk +
        ' | sem eventos nos recibos: ' +
        semEventos,
    )
  },
  (app) => {
    // Down: não há como desfazer uma restauração sem apagar dado recuperado.
    // Mantém o histórico reconstruído (é melhor que o fragmento corrompido).
    console.log('[0072] down: restauracao mantida (nao ha estado anterior valido).')
  },
)
