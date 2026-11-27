/// <reference path="../pb_data/types.d.ts" />
// 0106_news_fix_dnf_circuit.js
// NEWS-FIX-13 (14/11/2026)
//
// Pedido do dono: "tem que escrever o nome do circuito, não só a etapa".
// O hook já gera o nome (v0.0.633), mas as notícias de ABANDONO publicadas pelo
// backfill antigo saíram como "Gabriel Bortoleto abandona (volta 32)", sem pista.
// Esta migração insere " em <circuito>" no título dessas linhas.
//
// Escopo: só `paddock_news` desta carreira, só títulos de abandono sem pista.
// Sem schema. Down é no-op (reverter voltaria a esconder o circuito).

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const anoPadrao = 2027

    // Ano por temporada: `seasons.year` (o campo `season_year` não existe).
    const anoPorTemporada = {}
    try {
      const ts = app.findRecordsByFilter('seasons', 'career_id = "' + careerId + '"', '', 50, 0)
      for (const s of ts) anoPorTemporada[s.id] = Number(s.get('year')) || 0
    } catch (e) {
      /* segue */
    }

    // Circuito por (ano, etapa). Sem o ano, as duas temporadas se confundem —
    // foi exatamente o bug que colocou a R12 de 2026 no lugar da de 2027.
    const pistaPorAnoEtapa = {}
    try {
      const evs = app.findRecordsByFilter(
        'season_events',
        'career_id = "' + careerId + '"',
        '',
        500,
        0,
      )
      for (const e of evs) {
        const ano = anoPorTemporada[e.getString('season_id')] || 0
        const r = Number(e.get('round')) || 0
        const pista = e.getString('track_name') || ''
        if (ano && r && pista) pistaPorAnoEtapa[ano + '_' + r] = pista
      }
    } catch (e) {
      /* segue */
    }

    let corrigidas = 0

    let noticias = []
    try {
      noticias = app.findRecordsByFilter(
        'paddock_news',
        'career_id = "' + careerId + '"',
        '',
        1000,
        0,
      )
    } catch (e) {
      noticias = []
    }

    for (const n of noticias) {
      const titulo = n.getString('headline') || ''
      if (titulo.indexOf(' abandona (') < 0) continue
      if (titulo.indexOf(' em ') >= 0) continue

      const chave = n.getString('source_key') || ''
      const etapaTitulo = (titulo.match(/\(volta (\d+)\)/) || [])[1]
      const etapa = Number(n.get('round_number')) || 0
      const ano = Number(n.get('season_year')) || anoPadrao
      const pista = pistaPorAnoEtapa[ano + '_' + etapa] || ''

      if (!pista) continue

      // "Fulano abandona (volta 32)" -> "Fulano abandona em Circuito (volta 32)"
      const novo = titulo.replace(' abandona (', ' abandona em ' + pista + ' (')
      try {
        n.set('headline', novo)
        if (!n.getString('track_name')) n.set('track_name', pista)
        app.save(n)
        corrigidas++
      } catch (e) {
        /* uma linha com problema não para as outras */
      }
    }

    console.log('[NEWS-FIX-13] abandonos com circuito: ' + corrigidas)
  },
  (app) => {
    // Down: no-op. Reverter tiraria o nome do circuito do título.
  },
)
