/// <reference path="../pb_data/types.d.ts" />
// 0109_calendar_swap_apply.js
// CIRCUIT-SWAP-04 (14/11/2026)
//
// Por que existe uma TERCEIRA tentativa: as 0107 e 0108 já estavam aplicadas
// quando eu as editei. Migração aplicada NÃO roda de novo — editar o arquivo não
// reexecuta nada. Esta é a versão com a leitura correta desde o início.
//
// DEFEITO CORRIGIDO
//   Etapas 13 e 14 do calendário têm o `circuit_id` CERTO (R13 = CIR-0013 =
//   Spa, R14 = CIR-0014 = Hungaroring), mas os campos descritivos (nome, país,
//   voltas, km) estão invertidos entre elas.
//
//   A CORRIDA NÃO ESTÁ TROCADA — prova pela melhor volta homologada contra o
//   tempo de referência do catálogo:
//     R13 (rotulada "Hungaroring"): 105,176s  ×  ref Spa 104,7s
//     R14 (rotulada "Spa"):          76,551s  ×  ref Hungaroring 76,6s
//   Cada etapa correu na pista certa. Só o rótulo está errado.
//
//   Origem medida: o calendário oficial 2026 tem 3 versões — a v1 (arquivada)
//   estava CORRETA; v2 e v3 (publicada, usada em carreira nova) inverteram.
//
// LEITURA DE CAMPO JSON (a armadilha que custou duas tentativas)
//   `record.get()` de campo JSON devolve um tipo Go que se comporta como objeto
//   mas NÃO é array JS: `Array.isArray()` dá false e o código pula tudo sem
//   erro. A leitura confiável é `getString()` + `JSON.parse()`.
//
// Idempotente. Down no-op (reverter reintroduz a troca).

migrate(
  (app) => {
    // Verdade do catálogo para as duas etapas (da v1 do calendário, a correta).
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

    function lerJson(rec, campo) {
      try {
        const cru = rec.getString(campo)
        if (!cru) return null
        return JSON.parse(cru)
      } catch (e) {
        return null
      }
    }

    function corrigirRounds(rounds) {
      if (!Array.isArray(rounds)) return false
      let mudou = false
      for (const r of rounds) {
        const cid = String(r.circuit_id || '')
        const ref = REF[cid]
        const n = Number(r.round) || 0
        if (ref && (n === 13 || n === 14)) {
          for (const k in ref) {
            if (r[k] !== ref[k]) {
              r[k] = ref[k]
              mudou = true
            }
          }
        }
        // R21: nome oficial do catálogo. Não estava trocada, só divergente.
        if (cid === 'CIR-0021' && r.track_name !== 'Autódromo José Carlos Pace (Interlagos)') {
          r.track_name = 'Autódromo José Carlos Pace (Interlagos)'
          mudou = true
        }
      }
      return mudou
    }

    let cals = 0
    let careers = 0

    // 1) calendários oficiais de 2026 (publicado e arquivados)
    try {
      const todos = app.findRecordsByFilter('official_calendars', '', '', 50, 0)
      for (const cal of todos) {
        const ano = Number(cal.get('year')) || 0
        if (ano !== 2026) continue
        const rounds = lerJson(cal, 'rounds')
        if (!rounds || !corrigirRounds(rounds)) continue
        try {
          cal.set('rounds', rounds)
          app.save(cal)
          cals++
        } catch (e) {
          /* segue */
        }
      }
    } catch (e) {
      /* sem calendários */
    }

    // 2) calendar_frozen de cada carreira
    try {
      const todas = app.findRecordsByFilter('careers', '', '', 200, 0)
      for (const c of todas) {
        const frozen = lerJson(c, 'calendar_frozen')
        if (!frozen || !Array.isArray(frozen.rounds)) continue
        if (!corrigirRounds(frozen.rounds)) continue
        try {
          c.set('calendar_frozen', frozen)
          app.save(c)
          careers++
        } catch (e) {
          /* segue */
        }
      }
    } catch (e) {
      /* sem carreiras */
    }

    console.log('[CIRCUIT-SWAP-04] calendarios: ' + cals + ' | carreiras: ' + careers)
  },
  (app) => {
    // Down: no-op.
  },
)
