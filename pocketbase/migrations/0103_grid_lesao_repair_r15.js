/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0103: GRID-LESAO-01-REPAIR — tira o carro excedente do grid de Zandvoort.
 *
 * O DEFEITO
 * ---------
 * O grid da R15/2027 (Zandvoort, evento `nia5ynoifon43qn`, carreira `dz6x70tw5ce3vbr`)
 * foi gravado com **23 carros**, e a McLaren apareceu com TRÊS:
 *   P2  pil_0057  Lando Norris     (titular)
 *   P13 pil_0003  Kimi Antonelli   (substituto — assumiu o cockpit da lesionada)
 *   P23 pil_0017  Kaylee Countryman (lesionada, SEM_TEMPO)  <- carro extra
 *
 * Causa: `buildOfficialGrid` tinha um laço "defensivo" que repunha TODO competidor
 * ausente da classificação para garantir grid cheio. Como `buildCompetitorsList` lê a
 * configuração congelada (que sempre traz o titular original), a lesionada voltava por
 * ali como um carro a mais. A v0.0.667 (GRID-LESAO-01) corrigiu o código: não repõe
 * lesionado e trava um carro por cockpit.
 *
 * O QUE É ALTERADO
 * ----------------
 * Remove do `officialGrid` a entrada do piloto lesionado nesta etapa. Renumera
 * `gridPosition`/`finalPosition` de 1..N para não deixar buraco na sequência.
 * Preserva todas as outras entradas (identidade, tempos, equipe, status).
 *
 * ESCOPO: somente `season_events.results.weekendProgress.officialGrid` deste evento.
 * Não toca classificação, TLs, resultados homologados nem qualquer outro evento.
 */

migrate(
  (app) => {
    const eventId = 'nia5ynoifon43qn'
    const carreraId = 'dz6x70tw5ce3vbr'

    const evs = app.findRecordsByFilter('season_events', 'id = "' + eventId + '"', '', 1, 0)
    if (!evs || evs.length === 0) {
      console.log('[0103] evento não encontrado. Abortando.')
      return
    }
    const ev = evs[0]

    if (ev.getString('status') === 'COMPLETED') {
      console.log('[0103] evento já COMPLETED — não reescrevo. Abortando.')
      return
    }
    if (ev.getString('career_id') !== carreraId) {
      console.log('[0103] evento não é da carreira esperada. Abortando.')
      return
    }

    let results = {}
    try {
      const bruto = JSON.parse(ev.getString('results') || '{}')
      results = bruto && typeof bruto === 'object' ? bruto : {}
    } catch (_) {
      console.log('[0103] results ilegível. Abortando.')
      return
    }

    if (results.homologatedResult || results.raceResults) {
      console.log('[0103] evento tem resultado homologado — não toco. Abortando.')
      return
    }

    const wp = results.weekendProgress
    if (!wp || !Array.isArray(wp.officialGrid)) {
      console.log('[0103] officialGrid ausente. Abortando.')
      return
    }

    // Confirma a lesão vigente no ledger do fim de semana.
    const ledger = wp.contracts_ledger || {}
    const ativo = (ledger.injuryLedger && ledger.injuryLedger.active) || {}
    const lesao = ativo['pil_0017']
    if (!lesao) {
      console.log('[0103] sem lesão ativa para pil_0017. Abortando.')
      return
    }

    const totalAntes = wp.officialGrid.length

    // Remove a lesionada do grid (é o carro excedente).
    const restante = []
    let removidos = 0
    for (const g of wp.officialGrid) {
      if (g && g.driverId === 'pil_0017' && g.teamId === 'team_0002') {
        removidos++
        continue
      }
      restante.push(g)
    }

    if (removidos === 0) {
      console.log('[0103] lesionada não está no grid. Nada a fazer.')
      return
    }

    // Renumera sem buraco, preservando a ordem relativa.
    restante.forEach((g, idx) => {
      g.gridPosition = idx + 1
      g.finalPosition = idx + 1
    })

    wp.officialGrid = restante
    results.weekendProgress = wp
    ev.set('results', results)
    app.save(ev)

    // Recibo de auditoria.
    try {
      const col = app.findCollectionByNameOrId('career_receipts')
      const rec = new Record(col)
      rec.set('career_id', carreraId)
      rec.set('user_id', ev.getString('user_id'))
      rec.set('action_type', 'GRID_LESAO_REPAIR')
      rec.set('idempotency_key', 'GRID_LESAO_REPAIR_' + eventId)
      rec.set('payload', {
        evento: eventId,
        rodada: Number(ev.getInt('round')),
        motivo: 'carro excedente no grid: piloto lesionado reposto por laço defensivo',
        removidos: removidos,
        pilotosAntes: totalAntes,
        pilotosDepois: restante.length,
        mclarenDepois: restante.filter((g) => g && g.teamId === 'team_0002').map((g) => g.driverId),
        autorizadoPor: 'dono, 15/11/2026',
      })
      rec.set('status', 'EXECUTED')
      app.save(rec)
    } catch (e) {
      console.log('[0103] aviso: recibo não gravado: ' + e)
    }

    console.log(
      '[0103] GRID-LESAO-01-REPAIR: grid de ' +
        totalAntes +
        ' para ' +
        restante.length +
        ' carros (' +
        removidos +
        ' removido).',
    )
  },
  (app) => {
    // Down no-op: devolver ao grid um piloto lesionado reintroduziria o defeito.
    console.log('[0103 down] no-op: não repomos piloto lesionado no grid.')
  },
)
