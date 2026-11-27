// pocketbase/migrations/0067_podar_historico_componentes.js
// APEX-PERF-02 — Poda do histórico de uso dos componentes.
//
// DECISÃO DO DONO (11/11/2026): manter últimos 40 eventos + agregado permanente.
//
// POR QUE É SEGURO (verificado no código antes de escrever):
//   - O desgaste NÃO é recalculado somando usage_history. Ele vive em
//     car_components.condition_pct e car_components.mileage_km, números
//     acumulados que esta migração NÃO toca.
//   - Nenhum cálculo faz reduce/sum sobre usage_history: o array só é lido para
//     EXIBIR a telemetria da unidade (getEngineUsageHistory -> UI).
//   - Toda escrita é [...usage_history, novoEvento]: apenas acrescenta.
//   Logo, podar eventos antigos remove só o que a UI lista, e a UI passa a
//   listar os 40 mais recentes.
//
// PRESERVADO SEM EXCEÇÃO:
//   - condition_pct, mileage_km, level, status, is_installed, physical_serial
//   - installation_history: COMPLETO (poucos eventos; contam a vida da unidade)
//   - Agregados em `usage_history_rollup`: total de eventos, km totais, desgaste
//     total, sessões por tipo, primeira e última sessão.
//
// Idempotente: se o componente já tem `usage_history_rollup.podado_em`, é
// ignorado. Rodar de novo não soma nada duas vezes.

const LIMITE = 40

migrate(
  (app) => {
    // 1. Campo de agregado permanente
    const col = app.findCollectionByNameOrId('car_components')
    if (!col.fields.getByName('usage_history_rollup')) {
      col.fields.add(new JSONField({ name: 'usage_history_rollup', maxSize: 0, required: false }))
      app.save(col)
    }

    let componentes = 0
    let eventosArquivados = 0
    let bytesAntes = 0
    let bytesDepois = 0
    let jaPodados = 0

    // 2. Processa em lotes para não carregar o banco inteiro de uma vez
    let offset = 0
    const TAM_LOTE = 200
    for (;;) {
      let lote = []
      try {
        lote = app.findRecordsByFilter('car_components', '', 'id', TAM_LOTE, offset)
      } catch (e) {
        console.log('[0067] falha ao listar lote em offset ' + offset + ': ' + e)
        break
      }
      if (!lote || lote.length === 0) break
      offset += lote.length

      for (const comp of lote) {
        let hist = []
        const bruto = comp.get('usage_history')
        if (Array.isArray(bruto)) hist = bruto
        else if (typeof bruto === 'string' && bruto) {
          try {
            hist = JSON.parse(bruto)
          } catch (_) {
            hist = []
          }
        }
        if (!Array.isArray(hist)) hist = []

        try {
          bytesAntes += JSON.stringify(hist).length
        } catch (_) {}

        // Já podado antes: não mexe
        let roll = null
        try {
          const rBruto = comp.get('usage_history_rollup')
          if (rBruto && typeof rBruto === 'object') roll = rBruto
          else if (typeof rBruto === 'string' && rBruto) roll = JSON.parse(rBruto)
        } catch (_) {
          roll = null
        }
        if (roll && roll.podado_em) {
          jaPodados++
          try {
            bytesDepois += JSON.stringify(hist).length
          } catch (_) {}
          continue
        }

        // Nada a podar: deixa como está (sem criar rollup vazio)
        if (hist.length <= LIMITE) {
          try {
            bytesDepois += JSON.stringify(hist).length
          } catch (_) {}
          continue
        }

        const cortar = hist.length - LIMITE
        const descartados = hist.slice(0, cortar)
        const recentes = hist.slice(-LIMITE)

        let km = 0
        let desgaste = 0
        const porTipo = {}
        let primeira = null
        let ultima = null

        for (const ev of descartados) {
          if (!ev || typeof ev !== 'object') continue
          km += Number(ev.distanceKm) || 0
          desgaste += Number(ev.wearDeltaPct) || 0
          const t = ev.sessionType || 'FP'
          porTipo[t] = (Number(porTipo[t]) || 0) + 1
          const ts = ev.timestamp || null
          if (ts) {
            if (!primeira || String(ts) < String(primeira)) primeira = ts
            if (!ultima || String(ts) > String(ultima)) ultima = ts
          }
        }
        // A última sessão é sempre a mais recente do histórico completo
        for (const ev of recentes) {
          if (ev && ev.timestamp) {
            if (!ultima || String(ev.timestamp) > String(ultima)) ultima = ev.timestamp
            if (!primeira || String(ev.timestamp) < String(primeira)) primeira = ev.timestamp
          }
        }

        const rollup = {
          total_eventos: hist.length,
          eventos_arquivados: cortar,
          total_km: Math.round(km * 10) / 10,
          total_desgaste_pct: Math.round(desgaste * 100) / 100,
          sessoes_por_tipo: porTipo,
          primeira_sessao: primeira,
          ultima_sessao: ultima,
          limite_janela: LIMITE,
          podado_em: new Date().toISOString(),
        }

        comp.set('usage_history', recentes)
        comp.set('usage_history_rollup', rollup)
        app.save(comp)

        componentes++
        eventosArquivados += cortar
        try {
          bytesDepois += JSON.stringify(recentes).length
        } catch (_) {}
      }
    }

    console.log(
      '[0067] poda concluída: ' +
        componentes +
        ' componentes podados, ' +
        eventosArquivados +
        ' eventos agregados, ' +
        jaPodados +
        ' já estavam podados. Tamanho: ' +
        Math.round(bytesAntes / 1024) +
        ' KB -> ' +
        Math.round(bytesDepois / 1024) +
        ' KB',
    )
  },
  (app) => {
    // Down: remove o campo de agregado. NÃO desfaz a poda — os eventos antigos
    // foram convertidos em agregado por decisão do dono, e não podem ser
    // reidratados. O agregado é a fonte de verdade dos totais.
    try {
      const col = app.findCollectionByNameOrId('car_components')
      col.fields.removeByName('usage_history_rollup')
      app.save(col)
    } catch (_) {}
    console.log('[0067] down concluído (poda mantida por decisão de produto).')
  },
)
