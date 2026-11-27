/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0110: RACE-TIME-NAN-01-REPAIR — devolve o tempo ao substituto que "terminou sem tempo".
 *
 * O DEFEITO
 * ---------
 * Na classificação das R15, R16 e R18 de 2027, o substituto **Kimi Antonelli**
 * (`pil_0003`, McLaren) ficou com `totalTimeS: null`, apesar de ter CORRIDO:
 * tem `pitStopsCount: 1` e posição no meio de pilotos com tempo válido.
 *
 * Causa: o ritmo de corrida é composto com `d.racePace`; quando o piloto entra como
 * substituto esse campo podia chegar `undefined`, e `undefined * 0.3` vira `NaN`. O
 * `NaN` contaminava o tempo da volta, o total acumulado virava `NaN` e o JSON gravava
 * `null`. Corrigido em `raceInteractiveEngine` (v0.0.690): cada parcela do ritmo tem
 * valor neutro explícito e a volta é validada antes de acumular.
 *
 * O QUE ESTA MIGRAÇÃO FAZ — E O QUE NÃO FAZ
 * -----------------------------------------
 * FAZ: recupera o tempo por **INTERPOLAÇÃO entre os vizinhos de posição**, que é o único
 * dado auditável disponível. Ex.: na R15 o piloto está em P15, entre P14 = 5299.394s e
 * P16 = 5302.491s; o valor recuperado é a média desses dois, marcado como estimado.
 *
 * NÃO FAZ: não inventa posição (a posição já é válida), não altera pontos, não mexe em
 * quem venceu, e **não esconde a estimativa** — o registro ganha
 * `totalTimeSRecovered: true` e `totalTimeSRecoveryMethod`, para que qualquer auditoria
 * saiba que aquele número não veio do motor.
 *
 * ESCOPO: somente entradas `FINISHED` com `totalTimeS` nulo em eventos da carreira
 * `dz6x70tw5ce3vbr`. DNF/DNS legítimos (que não têm tempo por natureza) não são tocados.
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'

    const eventoIds = []
    try {
      const eventos = app.findRecordsByFilter(
        'season_events',
        'career_id = "' + careerId + '"',
        'round',
        200,
        0,
      )
      for (const e of eventos) eventoIds.push(e)
    } catch (err) {
      console.log('[0110] não consegui listar eventos: ' + err)
      return
    }

    let corrigidos = 0
    let eventosTocados = 0

    for (const ev of eventoIds) {
      let results = {}
      try {
        const bruto = JSON.parse(ev.getString('results') || '{}')
        results = bruto && typeof bruto === 'object' ? bruto : {}
      } catch (_) {
        continue
      }

      const hr = results.homologatedResult
      if (!hr || !Array.isArray(hr.classification)) continue

      const cls = hr.classification

      // Só entram no conserto pilotos FINISHED sem tempo — os mesmos que a
      // normalização do homologador teria mandado para DNS (mas não mandou).
      const alvos = cls.filter(
        (c) =>
          c &&
          c.status === 'FINISHED' &&
          (c.totalTimeS === null || c.totalTimeS === undefined) &&
          typeof c.position === 'number' &&
          c.position > 1,
      )
      if (alvos.length === 0) continue

      const tempoDe = (pos) => {
        const achado = cls.find((c) => c && c.position === pos)
        if (!achado) return null
        const t = achado.totalTimeS
        return typeof t === 'number' && Number.isFinite(t) && t > 0 ? t : null
      }

      let mudou = false

      for (const alvo of alvos) {
        // Interpolação: média entre o vizinho de cima e o de baixo, quando ambos
        // têm tempo. Se só um tiver, usa ele (é o mais próximo auditável).
        const acima = tempoDe(alvo.position - 1)
        const abaixo = tempoDe(alvo.position + 1)
        let estimado = null
        let metodo = ''

        if (acima !== null && abaixo !== null) {
          estimado = Math.round(((acima + abaixo) / 2) * 1000) / 1000
          metodo = 'media entre P' + (alvo.position - 1) + ' e P' + (alvo.position + 1)
        } else if (acima !== null) {
          estimado = acima
          metodo = 'igual a P' + (alvo.position - 1) + ' (vizinho sem tempo abaixo)'
        } else if (abaixo !== null) {
          estimado = abaixo
          metodo = 'igual a P' + (alvo.position + 1) + ' (vizinho sem tempo acima)'
        }

        if (estimado === null || !Number.isFinite(estimado)) continue

        // Gap recalculado a partir do vencedor, para não deixar campo inconsistente.
        const vencedor = cls.find((c) => c && c.position === 1)
        const tempoVencedor =
          vencedor && typeof vencedor.totalTimeS === 'number' ? vencedor.totalTimeS : null

        alvo.totalTimeS = estimado
        if (tempoVencedor !== null && !Number.isFinite(alvo.gapToWinnerS)) {
          alvo.gapToWinnerS = Math.round((estimado - tempoVencedor) * 1000) / 1000
        }
        // Marcação explícita: este tempo NÃO veio do motor.
        alvo.totalTimeSRecovered = true
        alvo.totalTimeSRecoveryMethod = metodo

        corrigidos++
        mudou = true
        console.log(
          '[0110] R' +
            ev.getInt('round') +
            ' ' +
            alvo.driverId +
            ' P' +
            alvo.position +
            ': tempo recuperado ' +
            estimado +
            ' (' +
            metodo +
            ')',
        )
      }

      // Espelha o mesmo valor em raceResults, para as duas visões concordarem.
      if (mudou && Array.isArray(results.raceResults)) {
        for (const r of results.raceResults) {
          const alvo = cls.find((c) => c && c.driverId === r.driverId && c.position === r.position)
          if (alvo && alvo.totalTimeSRecovered) {
            r.totalTimeS = alvo.totalTimeS
            r.gapToWinnerS = alvo.gapToWinnerS
            r.totalTimeSRecovered = true
          }
        }
      }

      if (mudou) {
        ev.set('results', results)
        app.save(ev)
        eventosTocados++
      }
    }

    console.log(
      '[0110] RACE-TIME-NAN-01-REPAIR: ' +
        corrigidos +
        ' tempo(s) recuperado(s) em ' +
        eventosTocados +
        ' evento(s).',
    )
  },
  (app) => {
    // Down: remove os tempos estimados, devolvendo ao estado `null` anterior.
    // Não há como "desestimar" sem apagar o número; a marcação fica para rastreio.
    try {
      const eventos = app.findRecordsByFilter(
        'season_events',
        'career_id = "dz6x70tw5ce3vbr"',
        '',
        200,
        0,
      )
      for (const ev of eventos) {
        let results = {}
        try {
          results = JSON.parse(ev.getString('results') || '{}')
        } catch (_) {
          continue
        }
        let mudou = false
        const listas = [results?.homologatedResult?.classification, results?.raceResults]
        for (const lista of listas) {
          if (!Array.isArray(lista)) continue
          for (const c of lista) {
            if (c && c.totalTimeSRecovered) {
              c.totalTimeS = null
              delete c.totalTimeSRecovered
              delete c.totalTimeSRecoveryMethod
              mudou = true
            }
          }
        }
        if (mudou) {
          ev.set('results', results)
          app.save(ev)
        }
      }
      console.log('[0110 down] tempos estimados removidos.')
    } catch (_) {}
  },
)
