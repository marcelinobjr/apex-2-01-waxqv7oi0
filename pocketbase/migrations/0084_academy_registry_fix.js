/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0084: APEX-ACADEMY-REGISTRY-FIX-01
 *
 * BUG (relatado pelo dono em 11/11/2026, erro visível na tela):
 *   "TypeError: Não é possível ler as propriedades de undefined (ao ler
 *    'gen_38d97d_2027_0001')"
 *
 * CAUSA:
 *   A migração 0083 criou `academyState.seasons[2027]` com equipes, pilotos e
 *   calendário, mas NÃO criou o índice `academyState.driversRegistry`.
 *   A tela da Academy lê esse índice em dois pontos:
 *     - getAcademyPageData → academyState.driversRegistry[d.driverId].seasons
 *     - AcademySeriesPage / perfil do piloto → academyState.driversRegistry[driverId]
 *   Com o índice ausente, qualquer piloto do grid derruba a página inteira —
 *   foi o gen_38d97d_2027_0001 (titular da Cadillac) que apareceu no erro.
 *
 * O QUE FAZ:
 *   1. Cria `driversRegistry` para cada piloto que está no grid da temporada,
 *      no formato que a tela espera (seasons[] com wasRaceDriver).
 *   2. Preenche também `teamsRegistry`, se a tela usar.
 *   3. Preserva quem já existir: só acrescenta o que falta.
 *
 * NÃO toca em: grid da F1, contratos, carteiras, resultados, calendário.
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const CHAVE = 'ACADEMY_REGISTRY_FIX_01_' + careerId

    try {
      const ja = app.findFirstRecordByFilter('career_receipts', 'idempotency_key = "' + CHAVE + '"')
      if (ja) {
        console.log('[0084] Recibo existente. Nada a fazer.')
        return
      }
    } catch (_) {}

    function lerJson(rec, campo) {
      let b = null
      try {
        b = rec.getString(campo)
      } catch (_) {
        b = null
      }
      if (!b) return null
      try {
        return JSON.parse(b)
      } catch (_) {
        return null
      }
    }

    let carreira = null
    try {
      carreira = app.findRecordById('careers', careerId)
    } catch (err) {
      console.log('[0084] carreira não encontrada: ' + err)
      return
    }
    const dono = carreira.getString('user_id')

    const estados = app.findRecordsByFilter(
      'career_state',
      "career_id = '" + careerId + "'",
      '',
      1,
      0,
    )
    if (estados.length === 0) {
      console.log('[0084] sem career_state — abortado.')
      return
    }
    const estado = estados[0]
    const ledger = lerJson(estado, 'contracts_ledger') || {}

    const academy = ledger.academyState || null
    if (!academy || !academy.seasons) {
      console.log('[0084] academyState ausente — nada a corrigir.')
      return
    }

    // Nome do piloto: catálogo → novatos gerados → próprio id
    function nomeDe(id) {
      try {
        const p = app.findFirstRecordByData('drivers', 'driver_id', id)
        const n = p.getString('display_name')
        if (n) return n
      } catch (_) {}
      for (const rk of ledger.generatedRookies || ledger.rookieRegistry || []) {
        if ((rk.id || rk.driverId) === id) return rk.nome || rk.name || id
      }
      return id
    }

    const registro =
      academy.driversRegistry && typeof academy.driversRegistry === 'object'
        ? academy.driversRegistry
        : {}
    const timesRegistro =
      academy.teamsRegistry && typeof academy.teamsRegistry === 'object'
        ? academy.teamsRegistry
        : {}

    let pilotosAdicionados = 0
    let equipesAdicionadas = 0
    const criados = []
    const equipesCriadas = []

    for (const ano of Object.keys(academy.seasons)) {
      const temp = academy.seasons[ano]
      if (!temp) continue
      const anoNum = Number(ano) || 0

      if (Array.isArray(temp.teams)) {
        for (const t of temp.teams) {
          // Registro da equipe
          if (t.teamId && !timesRegistro[t.teamId]) {
            timesRegistro[t.teamId] = {
              teamId: t.teamId,
              teamName: t.teamName,
              teamCode: t.teamCode,
              country: t.country,
              countryCode: t.countryCode,
              primaryColor: t.primaryColor,
              secondaryColor: t.secondaryColor,
              seasons: [
                {
                  seasonYear: anoNum,
                  wasRaceDriver: true,
                  points: 0,
                  wins: 0,
                  podiums: 0,
                },
              ],
            }
            equipesAdicionadas++
            equipesCriadas.push(t.teamId)
          }

          // Registro dos pilotos titulares
          const titulares = [t.driver1Id, t.driver2Id]
          for (let idx = 0; idx < titulares.length; idx++) {
            const id = titulares[idx]
            if (!id) continue
            if (!registro[id]) {
              registro[id] = {
                driverId: id,
                driverName: nomeDe(id),
                seasons: [],
              }
              pilotosAdicionados++
              criados.push(id)
            }
            const entrada = registro[id]
            if (!Array.isArray(entrada.seasons)) entrada.seasons = []
            const jaTem = entrada.seasons.some(function (s) {
              return s && s.seasonYear === anoNum
            })
            if (!jaTem) {
              entrada.seasons.push({
                seasonYear: anoNum,
                wasRaceDriver: true,
                teamId: t.teamId,
                teamName: t.teamName,
                points: 0,
                wins: 0,
                podiums: 0,
              })
            }
          }

          // Registro do reserva (não é race driver)
          if (t.reserveDriverId) {
            const id = t.reserveDriverId
            if (!registro[id]) {
              registro[id] = {
                driverId: id,
                driverName: nomeDe(id),
                seasons: [],
              }
              pilotosAdicionados++
              criados.push(id)
            }
            const entrada = registro[id]
            if (!Array.isArray(entrada.seasons)) entrada.seasons = []
            const jaTem = entrada.seasons.some(function (s) {
              return s && s.seasonYear === anoNum
            })
            if (!jaTem) {
              entrada.seasons.push({
                seasonYear: anoNum,
                wasRaceDriver: false,
                teamId: t.teamId,
                teamName: t.teamName,
                points: 0,
                wins: 0,
                podiums: 0,
              })
            }
          }
        }
      }
    }

    academy.driversRegistry = registro
    academy.teamsRegistry = timesRegistro
    ledger.academyState = academy

    estado.set('contracts_ledger', ledger)
    app.save(estado)

    try {
      const col = app.findCollectionByNameOrId('career_receipts')
      const rec = new Record(col)
      rec.set('career_id', careerId)
      rec.set('user_id', dono)
      rec.set('action_type', 'ACADEMY_REGISTRY_FIX')
      rec.set('idempotency_key', CHAVE)
      rec.set('status', 'EXECUTED')
      rec.set('payload', {
        action: 'APEX-ACADEMY-REGISTRY-FIX-01',
        pilotosAdicionados: pilotosAdicionados,
        equipesAdicionadas: equipesAdicionadas,
        totalPilotos: Object.keys(registro).length,
        totalEquipes: Object.keys(timesRegistro).length,
        exemplos: criados.slice(0, 10),
        executadoEm: new Date().toISOString(),
      })
      app.save(rec)
    } catch (err) {
      console.log('[0084] recibo nao gravado: ' + err)
    }

    console.log(
      '[0084] registry criado: ' +
        pilotosAdicionados +
        ' pilotos, ' +
        equipesAdicionadas +
        ' equipes. Total agora: ' +
        Object.keys(registro).length +
        ' pilotos.',
    )
  },
  (app) => {
    console.log('[0084] down: no-op. O registry e indice de leitura, nao dado de negocio.')
  },
)
