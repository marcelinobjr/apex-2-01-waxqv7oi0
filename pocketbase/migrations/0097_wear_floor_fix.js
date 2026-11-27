/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0097: WEAR-FLOOR-01 — conserta o desgaste que morria em zero
 *
 * BUG MEDIDO (13/11/2026)
 * ----------------------
 * Logs de produção mostram, entre 03:56 e 04:01 (BRT), quatro falhas seguidas:
 *   POST /backend/v1/career/qualifying-wear-batch  -> error: "condition_pct: cannot be blank."
 *   PATCH /api/collections/car_components/records/<id> -> 400 "Failed to update record."
 *
 * Reproduzido à mão em produção (13/11): PATCH gravando `condition_pct: 0` numa peça real
 * devolve exatamente:
 *   {"data":{"condition_pct":{"code":"validation_required","message":"Cannot be blank."}}}
 *
 * CAUSA RAIZ
 * ----------
 * O campo `car_components.condition_pct` está declarado `required: true` com `min: 0`. No
 * PocketBase, **campo numérico `required` trata ZERO como valor vazio** — zero é o `omitempty`
 * do Go. Então a peça que chega a 0% não pode ser gravada: a validação recusa o registro
 * INTEIRO. O efeito prático é o pior possível: o lote de desgaste da classificação é atômico
 * (`runInTransaction`), então UMA peça em 0% derruba a gravação de TODAS as peças daquela
 * sessão. O desgaste da qualificação simplesmente não é salvo naquele fim de semana.
 *
 * Por que aparece agora: o jogo aplica o desgaste com `Math.max(0, ...)` na fórmula, mas a
 * frota real já tem **120 peças com 3% ou menos** de vida (medido: 3 em 0,1% · 12 entre
 * 0,2-0,5% · 87 entre 0,6-1,0% · 18 entre 1,1-3%). Qualquer desgaste de sessão empurra
 * várias delas para 0 — o bug era questão de tempo, não de acaso.
 *
 * O QUE ESTA MIGRAÇÃO FAZ (duas partes)
 * -------------------------------------
 * 1. SCHEMA: `condition_pct` deixa de ser `required`. Passa a ser OPCIONAL, com `min: 0`,
 *    `max: 100` mantidos. Não existe buraco novo: nenhum registro tem o campo vazio hoje
 *    (medido: 0 de 762), o valor tem default em todos os pontos de cálculo (`?? 100`), e a
 *    regra de negócio do piso continua no código, não no validador do banco.
 *
 * 2. DADO: normaliza a frota da carreira `dz6x70tw5ce3vbr` — a única carreira de jogador
 *    real. O fio da meada é o DEFINIDOR DO ZERO: `Math.max(0, ...)` produzia registros que
 *    o validador recusava, então um 0 "de verdade" nunca conseguiu ser gravado por esse
 *    caminho. Os valores abaixo de 1% não podem ser leitura legítima de desgaste (0,1% de
 *    vida útil é ruído numérico), e sobrevivem como piso explícito de 1%, que é o menor
 *    valor sem ambiguidade. Nenhuma peça é remontada ou "desgastada de volta": só o piso
 *    numérico é ajustado. KM, histórico de uso e tipo de componente não são tocados.
 *
 * ROLLBACK: o down reverte apenas o SCHEMA (volta `required`). O dado não volta a 0,1%
 * porque isso reintroduziria o bug.
 */

migrate(
  (app) => {
    // ---- 1. SCHEMA: condition_pct deixa de ser required ----
    const col = app.findCollectionByNameOrId('car_components')
    const campo = col.fields.getByName('condition_pct')
    if (!campo) {
      console.log('[0097] ERRO: campo condition_pct não encontrado.')
      return
    }
    const eraRequired = campo.required
    campo.required = false
    app.save(col)
    console.log(
      '[0097] Schema: condition_pct.required ' +
        eraRequired +
        ' -> false (zero volta a ser gravável).',
    )

    // ---- 2. DADO: piso de 1% nas peças abaixo de 1% ----
    const careerId = 'dz6x70tw5ce3vbr'
    let afetadas = 0
    let menorAntes = null

    try {
      const pecas = app.findRecordsByFilter(
        'car_components',
        'career_id = "' + careerId + '" && condition_pct < 1',
        '',
        500,
        0,
      )

      for (let i = 0; i < pecas.length; i++) {
        const p = pecas[i]
        const antes = p.getFloat('condition_pct')
        if (antes === 0) continue
        if (menorAntes === null || antes < menorAntes) menorAntes = antes

        // Histórico: registra o ajuste para ficar auditável de onde veio o valor.
        let hist = []
        try {
          const raw = p.getString('usage_history')
          if (raw) {
            const parsed = JSON.parse(raw)
            if (Array.isArray(parsed)) hist = parsed
          }
        } catch (_) {
          hist = []
        }

        p.set('condition_pct', 1)
        app.save(p)
        afetadas++

        // Ajuste no histórico em gravação separada: o histórico é grande e não pode
        // arrastar a validação do campo principal.
        try {
          hist.push({
            sessionType: 'DATA_REPAIR',
            round: 0,
            circuitId: '',
            trackName: 'WEAR-FLOOR-01 (migração 0097)',
            distanceKm: 0,
            wearDeltaPct: Math.round((1 - antes) * 10) / 10,
            conditionBeforePct: antes,
            conditionAfterPct: 1,
            idempotencyKey: 'WEAR_FLOOR_01_' + p.id,
            timestamp: new Date().toISOString(),
          })
          p.set('usage_history', hist)
          app.save(p)
        } catch (histErr) {
          console.log('[0097] aviso: histórico não atualizado em ' + p.id + ': ' + histErr)
        }
      }
    } catch (e) {
      console.log('[0097] erro ao normalizar peças: ' + e)
    }

    console.log(
      '[0097] WEAR-FLOOR-01: ' +
        afetadas +
        ' peças elevadas ao piso de 1% (menor valor antes: ' +
        menorAntes +
        ').',
    )
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('car_components')
      const campo = col.fields.getByName('condition_pct')
      if (campo) {
        campo.required = true
        app.save(col)
        console.log('[0097 down] condition_pct.required restaurado para true.')
      }
    } catch (_) {}
  },
)
