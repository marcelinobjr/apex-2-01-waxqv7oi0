/// <reference path="../pb_data/types.d.ts" />
// 0103_news_fix_season_and_circuit.js
// NEWS-FIX-08 (14/11/2026)
//
// Corrige as notícias JÁ publicadas que saíram erradas pelo mesmo bug do hook
// (corrigido nas v0.0.624–0.0.628):
//   - acidente com o id cru e no ano errado ("Acidente com pil_0027", 2026);
//   - resultado de corrida sem o NOME do circuito ("Max Verstappen vence (R12)").
//
// Causa MEDIDA no banco: a carreira tem 2 temporadas (2026 e 2027) com 24
// eventos cada, os mesmos números de etapa, e `season_events.season_year` está
// vazio em todos os 48 eventos. O ano vive em `seasons.year`, ligado por
// `season_id`. O hook lia `season.season_year` (inexistente) -> "undefined".
//
// Escopo: só linhas de `paddock_news` desta carreira com título defeituoso.
// Nada de schema. Down é no-op: reverter reintroduziria o defeito.

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'

    // Ano por temporada (campo `year`, não `season_year`).
    const anoPorTemporada = {}
    try {
      const temporadas = app.findRecordsByFilter(
        'seasons',
        'career_id = "' + careerId + '"',
        '',
        50,
        0,
      )
      for (const s of temporadas) anoPorTemporada[s.id] = Number(s.get('year')) || 0
    } catch (e) {
      /* segue sem mapa */
    }

    // Evento por (ano, etapa) — é a única forma de separar 2026 de 2027.
    const eventos = {}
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
        const etapa = Number(e.get('round')) || 0
        if (!ano || !etapa) continue
        eventos[ano + '_' + etapa] = e
      }
    } catch (e) {
      /* segue sem mapa */
    }

    // Nomes de piloto: `display_name` (o campo `nome` não existe em drivers).
    const nomes = {}
    try {
      const drvs = app.findRecordsByFilter('drivers', '', '', 500, 0)
      for (const d of drvs) {
        const curto = d.getString('driver_id')
        const nome = d.getString('display_name') || ''
        if (curto && nome) nomes[curto] = nome
      }
    } catch (e) {
      /* segue sem mapa */
    }

    const anoCorrente = 2027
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
      const chave = n.getString('source_key') || ''
      const etapa = Number(n.get('round_number')) || 0
      let mudou = false

      // 1) Acidente com id cru: troca pelo nome e acerta o ano (2027).
      if (titulo.indexOf('Acidente com pil_') >= 0) {
        const idCru = (titulo.match(/pil_[0-9]+/) || [''])[0]
        const nome = nomes[idCru] || idCru
        const ev = eventos[anoCorrente + '_' + etapa]
        const pista = ev ? ev.getString('track_name') : ''
        n.set(
          'headline',
          'Acidente com ' + nome + (pista ? ' em ' + pista : '') + ': piloto sai ileso',
        )
        if (nome) n.set('driver_name', nome)
        if (pista) n.set('track_name', pista)
        n.set('season_year', anoCorrente)
        // a chave também estava com "undefined": normaliza para o padrão novo
        if (chave.indexOf('undefined') >= 0) {
          n.set('source_key', chave.replace('undefined', String(anoCorrente)))
        }
        mudou = true
      }

      // 2) Resultado de corrida sem o nome do circuito no título.
      const ehResultado = chave.indexOf('RACE_MAIN_') === 0 || chave.indexOf('RACE_TEAM_') === 0
      if (ehResultado && titulo.indexOf(' em ') < 0 && etapa) {
        const ano = Number(n.get('season_year')) || anoCorrente
        const ev = eventos[ano + '_' + etapa]
        const pista = ev ? ev.getString('track_name') : ''
        if (pista) {
          n.set('track_name', pista)
          // "Max Verstappen vence (R12)" -> "... vence em Silverstone Circuit (R12)"
          if (titulo.indexOf(' vence (') >= 0) {
            n.set('headline', titulo.replace(' vence (', ' vence em ' + pista + ' ('))
          } else if (titulo.indexOf('soma') === 0 || titulo.indexOf('Sua equipe soma') === 0) {
            n.set('headline', titulo.replace(/ \(R[0-9]+\)$/, ' em ' + pista))
          }
          mudou = true
        }
      }

      if (mudou) {
        try {
          app.save(n)
          corrigidas++
        } catch (e) {
          /* uma notícia com problema não para as outras */
        }
      }
    }

    console.log('[NEWS-FIX-08] notícias corrigidas: ' + corrigidas)
  },
  (app) => {
    // Down: no-op. Reverter reintroduziria os títulos com id cru.
  },
)
