/// <reference path="../pb_data/types.d.ts" />
// 0104_news_fix_names_and_year.js
// NEWS-FIX-09 (14/11/2026) — correção final dos dados de notícia
//
// O que sobrou errado depois das 0102/0103 (medido no banco):
//   (a) 23 notícias com o id cru no título — "pil_0150 assina com Toyota"
//       (transferências, rookies). Mesmo defeito do mapa de nomes: o hook
//       lia o campo `nome`, que NÃO existe em `drivers`; os campos são
//       `display_name` e `driver_id`.
//   (b) a notícia de acidente seguia com ano 2026 e chave
//       `ACCIDENT_OK_..._0_R12` — o ano do evento não era resolvido.
//
// Estratégia: derivar o ano da TEMPORADA VIGENTE da carreira
// (`careers.current_year`) e da temporada ligada ao evento por `season_id`.
// Escopo: só `paddock_news` desta carreira. Sem schema. Down é no-op.

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'

    // Ano vigente da carreira (fonte de verdade para "a etapa atual").
    let anoVigente = 2027
    try {
      const c = app.findRecordById('careers', careerId)
      anoVigente = Number(c.get('current_year')) || anoVigente
    } catch (e) {
      /* mantém o padrão */
    }

    // Ano por temporada (`seasons.year`, não `season_year`).
    const anoPorTemporada = {}
    try {
      const ts = app.findRecordsByFilter('seasons', 'career_id = "' + careerId + '"', '', 50, 0)
      for (const s of ts) anoPorTemporada[s.id] = Number(s.get('year')) || 0
    } catch (e) {
      /* segue */
    }

    // Nomes: driver_id -> display_name (o campo `nome` não existe).
    const nomes = {}
    try {
      const drvs = app.findRecordsByFilter('drivers', '', '', 500, 0)
      for (const d of drvs) {
        const curto = d.getString('driver_id')
        const nome = d.getString('display_name') || ''
        if (curto && nome) nomes[curto] = nome
      }
    } catch (e) {
      /* segue */
    }

    // Etapas que existem na temporada vigente (para marcar o ano certo).
    const etapasVigentes = {}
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
        if (ano === anoVigente && r) etapasVigentes[r] = e
      }
    } catch (e) {
      /* segue */
    }

    let trocouNome = 0
    let acertouAno = 0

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
      let titulo = n.getString('headline') || ''
      let mudou = false

      // (a) troca todo id cru "pil_NNNN" pelo nome, em qualquer título.
      if (titulo.indexOf('pil_') >= 0) {
        const novo = titulo.replace(/pil_[0-9]+/g, (id) => nomes[id] || id)
        if (novo !== titulo) {
          titulo = novo
          n.set('headline', novo)
          mudou = true
          trocouNome++
        }
      }

      // (b) ano + chave das notícias de etapa da temporada vigente.
      const etapa = Number(n.get('round_number')) || 0
      const ehAcidente = titulo.indexOf('Acidente') >= 0
      if (etapa && etapasVigentes[etapa]) {
        const anoAtualNoticia = Number(n.get('season_year')) || 0
        if (ehAcidente || anoAtualNoticia !== anoVigente) {
          n.set('season_year', anoVigente)
          mudou = true
          acertouAno++
        }
        const chave = n.getString('source_key') || ''
        if (chave.indexOf('_0_') >= 0 || chave.indexOf('undefined') >= 0) {
          n.set(
            'source_key',
            chave.replace(/_0_/g, '_' + anoVigente + '_').replace(/undefined/g, String(anoVigente)),
          )
          mudou = true
        }
        // nome do circuito, quando a notícia é de etapa e ainda não tem
        const pista = etapasVigentes[etapa].getString('track_name')
        if (pista && !n.getString('track_name')) {
          n.set('track_name', pista)
          mudou = true
        }
      }

      if (mudou) {
        try {
          app.save(n)
        } catch (e) {
          /* uma linha com problema não para as outras */
        }
      }
    }

    console.log(
      '[NEWS-FIX-09] nomes trocados: ' + trocouNome + ' | anos/chaves acertados: ' + acertouAno,
    )
  },
  (app) => {
    // Down: no-op. Reverter reintroduziria títulos com id cru.
  },
)
