/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0078: APEX-REPLAY-PURGE-01 — Remove o replay das corridas antigas.
 *
 * POR QUE (medido em 11/11/2026):
 *   `results.replay` era ~95% do peso de um evento concluído: 24,8 MB em 48
 *   eventos, com replays de até 251 KB. Isso fazia o salvamento do fim de semana
 *   (PATCH de Q3) levar minutos e o carregamento baixar dezenas de MB.
 *
 * O QUE SAI: somente `results.replay` (os frames da animação da corrida).
 *
 * O QUE FICA (integralmente preservado):
 *   - `results.raceResults` e `results.sprintResults` — a classificação
 *   - `results.homologatedResult` — o resultado oficial
 *   - `results.pointsDistributed`, `podiumDriverIds`, `fastestLapDriverId`
 *   - `results.weekendProgress`, `interactiveSessionState`, treinos, grids,
 *     inventário de pneus, planos de estratégia
 *   - `car_components.usage_history` e `installation_history` — o histórico
 *     das peças NÃO é tocado por esta migração
 *   - Todo o resto de `results`, campo por campo
 *
 * REGRAS DE SEGURANÇA:
 *   1. Nunca toca evento cujo status não seja COMPLETED — corrida em andamento
 *      usa o replay para retomada (é o caso que salvou Jeddah).
 *   2. Preserva o replay dos 3 eventos concluídos mais recentes de cada carreira,
 *      para o jogador ainda poder rever a última corrida.
 *   3. Trabalha em lotes com limite de eventos, para não estourar o timeout —
 *      foi o timeout que travou a tentativa anterior (0076).
 *   4. Idempotente: se `results.replay` não existe, o evento é pulado.
 *   5. Grava recibo por carreira com o total de bytes liberados.
 *
 * REVERSÃO: o `down` não restaura os replays (o dado removido não é guardado).
 * Esta poda é uma decisão de produto irreversível, aprovada em 11/11/2026.
 * Histórico, resultados e desgaste NÃO são afetados.
 */

migrate(
  (app) => {
    const LIMITE_EVENTOS = 60
    const PRESERVAR_RECENTES = 3

    function pesa(v) {
      try {
        if (v === undefined || v === null) return 0
        return JSON.stringify(v).length
      } catch (_) {
        return 0
      }
    }

    function normaliza(raw) {
      if (!raw) return {}
      if (typeof raw === 'string') {
        try {
          return JSON.parse(raw)
        } catch (_) {
          return {}
        }
      }
      return raw
    }

    // ---------- Carreiras existentes ----------
    let carreiras = []
    try {
      carreiras = app.findRecordsByFilter('careers', '', 'id', 100, 0)
    } catch (err) {
      console.log('[0078] erro ao listar carreiras: ' + err)
      return
    }

    let totalEventosLidos = 0
    let totalPuladosNaoConcluidos = 0
    let totalPuladosRecentes = 0
    let totalRemovidos = 0
    let bytesLiberados = 0
    const porCarreira = []

    for (const car of carreiras) {
      const careerId = car.id
      let eventos = []
      try {
        eventos = app.findRecordsByFilter(
          'season_events',
          "career_id = '" + careerId + "'",
          '-created',
          LIMITE_EVENTOS,
          0,
        )
      } catch (_) {
        continue
      }
      if (!eventos || eventos.length === 0) continue
      totalEventosLidos += eventos.length

      const concluidos = eventos.filter(function (ev) {
        return ev.getString('status') === 'COMPLETED'
      })
      const recentes = {}
      concluidos.slice(0, PRESERVAR_RECENTES).forEach(function (ev) {
        recentes[ev.id] = true
      })

      let removidosCarreira = 0
      let bytesCarreira = 0

      for (const ev of eventos) {
        const obj = normaliza(ev.get('results'))
        if (!obj || !obj.replay) continue

        if (ev.getString('status') !== 'COMPLETED') {
          totalPuladosNaoConcluidos++
          continue
        }
        if (recentes[ev.id]) {
          totalPuladosRecentes++
          continue
        }

        const b = pesa(obj.replay)
        try {
          const novo = Object.assign({}, obj)
          delete novo.replay
          novo.replayRemovedAt = new Date().toISOString()
          novo.replayRemovedBytes = b
          ev.set('results', novo)
          app.save(ev)
          removidosCarreira++
          bytesCarreira += b
        } catch (err) {
          console.log('[0078] falha ao podar ' + ev.id + ': ' + err)
        }
      }

      if (removidosCarreira > 0) {
        totalRemovidos += removidosCarreira
        bytesLiberados += bytesCarreira
        porCarreira.push({
          career: careerId,
          eventos: removidosCarreira,
          kb: Math.round(bytesCarreira / 1024),
        })

        try {
          const col = app.findCollectionByNameOrId('career_receipts')
          const rec = new Record(col)
          rec.set('career_id', careerId)
          rec.set('user_id', car.getString('user_id'))
          rec.set('action_type', 'REPLAY_PURGE')
          rec.set('idempotency_key', 'REPLAY_PURGE_01_' + careerId)
          rec.set('status', 'EXECUTED')
          rec.set('payload', {
            action: 'APEX-REPLAY-PURGE-01',
            eventosPodados: removidosCarreira,
            kbLiberados: Math.round(bytesCarreira / 1024),
            preservadosRecentes: Math.min(concluidos.length, PRESERVAR_RECENTES),
            executadoEm: new Date().toISOString(),
          })
          app.save(rec)
        } catch (err) {
          console.log('[0078] recibo não gravado para ' + careerId + ': ' + err)
        }
      }
    }

    console.log(
      '[0078] REPLAY-PURGE concluído. Eventos lidos: ' +
        totalEventosLidos +
        ' | replays removidos: ' +
        totalRemovidos +
        ' | ' +
        Math.round(bytesLiberados / 1024) +
        ' KB liberados | preservados (não concluídos): ' +
        totalPuladosNaoConcluidos +
        ' | preservados (3 mais recentes): ' +
        totalPuladosRecentes,
    )
  },
  (app) => {
    // Sem reversão: os frames removidos não são guardados em lugar nenhum.
    // Resultados, classificação e histórico de peças permanecem intactos.
    console.log(
      '[0078] down: no-op. Os replays removidos não são restauráveis ' +
        '(decisão de produto de 11/11/2026). Nenhum outro dado foi afetado.',
    )
  },
)
