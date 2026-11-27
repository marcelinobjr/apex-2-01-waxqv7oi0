/// <reference path="../pb_data/types.d.ts" />
// 0105_news_normalize_race_keys.js
// NEWS-FIX-10 (14/11/2026)
//
// POR QUE ESTA MIGRAÇÃO EXISTE (efeito colateral que eu criei):
//   O hook `news_sync` passou a gravar as chaves de resultado com o ANO
//   (`RACE_MAIN_2027_12`), porque sem o ano a R12 de 2026 e a de 2027
//   colidiam. Mas as notícias já publicadas têm a chave ANTIGA
//   (`RACE_MAIN_12`). O hook deduplica por `source_key`, então na próxima
//   sincronização ele NÃO reconheceria as antigas e publicaria TODAS as
//   corridas de novo — 116 duplicatas no feed.
//
// Esta migração renomeia as chaves antigas para o padrão novo, deixando o feed
// consistente antes de qualquer nova sincronização.
//
// Escopo: só `source_key` de linhas desta carreira. Sem schema. Down no-op.

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const anoPadrao = 2027

    let renomeadas = 0
    let conflitos = 0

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

    const existentes = {}
    for (const n of noticias) existentes[n.getString('source_key')] = true

    for (const n of noticias) {
      const chave = n.getString('source_key') || ''
      if (!chave) continue

      // Só as chaves de corrida SEM ano. O padrão novo é <PREFIXO>_<ano>_<etapa>...
      let nova = ''
      let m = chave.match(/^(RACE_MAIN|RACE_TEAM|RACE_COMEBACK)_([0-9]+)$/)
      if (m) {
        nova = m[1] + '_' + (Number(n.get('season_year')) || anoPadrao) + '_' + m[2]
      }
      if (!nova) {
        m = chave.match(/^RACE_DNF_([0-9]+)_(.+)$/)
        if (m) {
          nova = 'RACE_DNF_' + (Number(n.get('season_year')) || anoPadrao) + '_' + m[1] + '_' + m[2]
        }
      }
      if (!nova) {
        // Chaves com "undefined" na posição do ano.
        if (chave.indexOf('undefined') >= 0) {
          nova = chave.replace(/undefined/g, String(Number(n.get('season_year')) || anoPadrao))
        } else {
          continue
        }
      }

      if (nova === chave) continue
      if (existentes[nova]) {
        // Já existe a versão com ano: esta é duplicata antiga, não renomeia.
        conflitos++
        continue
      }

      try {
        n.set('source_key', nova)
        app.save(n)
        existentes[nova] = true
        delete existentes[chave]
        renomeadas++
      } catch (e) {
        /* segue para a próxima */
      }
    }

    console.log(
      '[NEWS-FIX-10] chaves normalizadas: ' + renomeadas + ' | já existentes: ' + conflitos,
    )
  },
  (app) => {
    // Down: no-op. Reverter faria o hook duplicar todas as corridas de novo.
  },
)
