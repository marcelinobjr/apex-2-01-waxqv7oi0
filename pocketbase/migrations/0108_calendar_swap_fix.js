/// <reference path="../pb_data/types.d.ts" />
// 0108_calendar_swap_fix.js
// CIRCUIT-SWAP-02 (14/11/2026) — conclusão do CIRCUIT-SWAP-01
//
// POR QUE UMA SEGUNDA MIGRAÇÃO
//   A 0107 corrigiu os `season_events` (campos escalares) mas NÃO o
//   `calendar_frozen` nem o `official_calendars`: neles os dados são CAMPO
//   JSON, e `record.get()` devolve TEXTO nesta instância — `Array.isArray()`
//   dava false e meu guard pulava tudo em silêncio, sem erro. Corrigido aqui
//   com leitura por `getString` + `JSON.parse`.
//
// O QUE CORRIGE
//   As etapas 13 e 14 têm o `circuit_id` CORRETO (R13 = CIR-0013 = Spa,
//   R14 = CIR-0014 = Hungaroring), mas os campos descritivos estão invertidos.
//   Prova de que a corrida está na pista certa: a melhor volta homologada da R13
//   foi 105,176s (referência de Spa: 104,7s) e a da R14 foi 76,551s (referência
//   de Hungaroring: 76,6s).
//
//   Também unifica o nome da R21 com o catálogo
//   ("Autódromo de Interlagos" -> "Autódromo José Carlos Pace (Interlagos)").
//   A R21 não estava trocada, só com nome divergente.
//
// Valores de referência (da versão v1 do calendário oficial, que estava certa):
//   CIR-0013 Spa-Francorchamps  | BE | Bélgica | 44 voltas | 7.004 km
//   CIR-0014 Hungaroring        | HU | Hungria | 70 voltas | 4.381 km
//
// Idempotente. Down é no-op (reverter reintroduz a troca).

migrate(
  (app) => {
    const REF = {
      'CIR-0013': {
        track_name: 'Circuit de Spa-Francorchamps',
        country_code: 'BE',
        country_name: 'Bélgica',
        laps: 44,
        length_km: 7.004,
      },
      'CIR-0014': {
        track_name: 'Hungaroring',
        country_code: 'HU',
        country_name: 'Hungria',
        laps: 70,
        length_km: 4.381,
      },
    }

    // Lê campo JSON: nesta instância `get()` devolve um tipo Go que se comporta
    // como objeto mas NÃO é array JS (`Array.isArray` = false) — foi por isso
    // que a 0107 pulou tudo em silêncio. A leitura confiável é `getString` +
    // `JSON.parse`, que devolve array/objeto JS de verdade.
    function lerJsonCampo(rec, campo) {
      try {
        const cru = rec.getString(campo)
        if (!cru) return null
        return JSON.parse(cru)
      } catch (e) {
        return null
      }
    }

    // Aplica a verdade do catálogo nas rodadas 13/14 (e o nome da R21).
    function corrigirRounds(rounds) {
      let mudou = false
      if (!Array.isArray(rounds)) return false
      for (const r of rounds) {
        const n = Number(r.round) || 0
        const cid = String(r.circuit_id || '')
        const ref = REF[cid]
        if (ref && (n === 13 || n === 14)) {
          for (const k of Object.keys(ref)) {
            if (r[k] !== ref[k]) {
              r[k] = ref[k]
              mudou = true
            }
          }
        }
        // R21: nome oficial do catálogo (autódromo em São Paulo).
        if (cid === 'CIR-0021' && r.track_name !== 'Autódromo José Carlos Pace (Interlagos)') {
          r.track_name = 'Autódromo José Carlos Pace (Interlagos)'
          mudou = true
        }
      }
      return mudou
    }

    let calCorrigidos = 0
    let careersCorrigidas = 0

    // ---------- calendários oficiais (publicado e arquivados) ----------
    try {
      const cals = app.findRecordsByFilter('official_calendars', '', '', 50, 0)
      for (const cal of cals) {
        const rounds = lerJsonCampo(cal, 'rounds')
        if (!rounds) continue
        // Não mexe em calendário de outro ano (2024 tem outro conjunto).
        const ano = Number(cal.get('year')) || 0
        if (ano && ano !== 2026) continue
        if (!corrigirRounds(rounds)) continue
        try {
          cal.set('rounds', rounds)
          app.save(cal)
          calCorrigidos++
        } catch (e) {
          /* segue */
        }
      }
    } catch (e) {
      /* sem calendários */
    }

    // ---------- calendar_frozen das carreiras ----------
    try {
      const careers = app.findRecordsByFilter('careers', '', '', 200, 0)
      for (const c of careers) {
        const frozen = lerJsonCampo(c, 'calendar_frozen')
        if (!frozen || !Array.isArray(frozen.rounds)) continue
        if (!corrigirRounds(frozen.rounds)) continue
        try {
          c.set('calendar_frozen', frozen)
          app.save(c)
          careersCorrigidas++
        } catch (e) {
          /* segue */
        }
      }
    } catch (e) {
      /* sem carreiras */
    }

    console.log(
      '[CIRCUIT-SWAP-02] calendarios oficiais: ' +
        calCorrigidos +
        ' | carreiras: ' +
        careersCorrigidas,
    )
  },
  (app) => {
    // Down: no-op. Reverter reintroduziria a troca Spa/Hungaroring.
  },
)
