/// <reference path="../pb_data/types.d.ts" />
// 0107_calendar_swap_r13_r14.js
// CIRCUIT-SWAP-01 (14/11/2026)
//
// O DONO REPORTOL: "as imagens de spa e hungaroring estão trocadas. verifica se
// o circuito está trocado tb".
//
// DIAGNÓSTICO MEDIDO (não é palpite):
//   O `circuit_id` do evento está CERTO — R13 = CIR-0013, R14 = CIR-0014.
//   Os DADOS DESCRITIVOS é que inverteram entre as duas etapas. Prova pela volta
//   mais rápida homologada, comparada ao tempo de referência do catálogo:
//     R13 (gravado "Hungaroring"): melhor volta 105,176s  ×  ref Spa 104,7s
//     R14 (gravado "Spa"):         melhor volta  76,551s  ×  ref Hungaroring 76,6s
//   Ou seja: a corrida NÃO está trocada. Cada etapa correu na pista certa. Só os
//   rótulos (nome, país, voltas, km) é que trocaram de etapa.
//
// ORIGEM: o calendário oficial de 2026 tem 3 versões.
//   v1 (pkcilfsxixanecn, ARQUIVADA) — CORRETA: R13 = Spa, R14 = Hungaroring
//   v2 (gz6sxd95w739fsa, ARQUIVADA) — já invertida
//   v3 (xvkq33cq5h0b2rm, PUBLICADA) — invertida: é a usada em toda carreira nova
//
// O QUE ESTA MIGRAÇÃO FAZ
//   1. Corrige o calendário oficial publicado (v3) — a raiz, para carreira nova
//      nascer certa.
//   2. Corrige o `calendar_frozen` das carreiras existentes.
//   3. Corrige `season_events.track_name` (15 registros em 4 carreiras).
//   4. Unifica o nome do circuito da R21 com o catálogo
//      ("Autódromo de Interlagos" -> "Autódromo José Carlos Pace (Interlagos)").
//      A R21 NÃO estava trocada — era só nome divergente.
//
// MÉTODO: trocar os campos descritivos entre as etapas 13 e 14, preservando o
// `circuit_id` de cada uma (que está correto) e as sessões. Idempotente: se já
// estiver certo, não altera. Down é no-op (reverter reintroduz o defeito).

migrate(
  (app) => {
    // Campos descritivos que pertencem ao CIRCUITO e portanto acompanham o id.
    const CAMPOS_EVENTO = ['track_name', 'country_code', 'country_name', 'length_km', 'laps']
    const CAMPOS_CALENDARIO = ['track_name', 'country_code', 'country_name', 'length_km', 'laps']

    let calCorrigido = 0
    let careersCorrigidas = 0
    let eventosCorrigidos = 0

    // ---------- 1. calendário oficial publicado ----------
    try {
      const cals = app.findRecordsByFilter(
        'official_calendars',
        'status = "PUBLISHED" && year = 2026',
        '',
        20,
        0,
      )
      for (const cal of cals) {
        const rounds = cal.get('rounds') || []
        const r13 = rounds.find((r) => Number(r.round) === 13)
        const r14 = rounds.find((r) => Number(r.round) === 14)
        if (!r13 || !r14) continue
        // Já correto? R13 tem de ser CIR-0013 com nome de Spa.
        if (String(r13.track_name || '').indexOf('Spa') >= 0) continue
        if (String(r13.track_name || '').indexOf('Hungar') < 0) continue

        // Swap dos campos descritivos entre as duas etapas.
        for (const campo of CAMPOS_CALENDARIO) {
          const a = r13[campo]
          r13[campo] = r14[campo]
          r14[campo] = a
        }
        cal.set('rounds', rounds)
        try {
          app.save(cal)
          calCorrigido++
        } catch (e) {
          /* segue */
        }
      }
    } catch (e) {
      /* sem calendários */
    }

    // ---------- 2. calendar_frozen das carreiras ----------
    try {
      const careers = app.findRecordsByFilter('careers', '', '', 200, 0)
      for (const c of careers) {
        let frozen = c.get('calendar_frozen')
        if (!frozen || !Array.isArray(frozen.rounds)) continue
        const rounds = frozen.rounds
        const r13 = rounds.find((r) => Number(r.round) === 13)
        const r14 = rounds.find((r) => Number(r.round) === 14)
        if (!r13 || !r14) continue
        if (String(r13.track_name || '').indexOf('Spa') >= 0) continue
        if (String(r13.track_name || '').indexOf('Hungar') < 0) continue

        for (const campo of CAMPOS_CALENDARIO) {
          const a = r13[campo]
          r13[campo] = r14[campo]
          r14[campo] = a
        }
        frozen = { ...frozen, rounds }
        c.set('calendar_frozen', frozen)
        try {
          app.save(c)
          careersCorrigidas++
        } catch (e) {
          /* segue */
        }
      }
    } catch (e) {
      /* sem carreiras */
    }

    // ---------- 3. season_events.track_name ----------
    // Aqui a verdade é o `circuit_id`: o nome tem de ser o do catálogo.
    const nomePorCircuito = {}
    try {
      const circs = app.findRecordsByFilter('circuits', '', '', 300, 0)
      for (const x of circs) {
        const cid = x.getString('circuit_id')
        const nome = x.getString('display_name')
        if (cid && nome) nomePorCircuito[cid] = nome
      }
    } catch (e) {
      /* segue */
    }

    try {
      const evs = app.findRecordsByFilter('season_events', '', '', 500, 0)
      for (const ev of evs) {
        const cid = ev.getString('circuit_id')
        const correto = nomePorCircuito[cid]
        if (!correto) continue
        const atual = ev.getString('track_name')
        if (atual === correto) continue
        // Corrige qualquer divergência de nome, não só R13/R14: o id manda.
        ev.set('track_name', correto)
        try {
          app.save(ev)
          eventosCorrigidos++
        } catch (e) {
          /* segue */
        }
      }
    } catch (e) {
      /* sem eventos */
    }

    console.log(
      '[CIRCUIT-SWAP-01] calendario oficial: ' +
        calCorrigido +
        ' | carreiras: ' +
        careersCorrigidas +
        ' | eventos: ' +
        eventosCorrigidos,
    )
  },
  (app) => {
    // Down: no-op. Reverter reintroduziria a troca de Spa/Hungaroring.
  },
)
