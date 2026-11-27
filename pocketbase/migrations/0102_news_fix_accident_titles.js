/// <reference path="../pb_data/types.d.ts" />
// 0102_news_fix_accident_titles.js
// NEWS-FIX-05 (14/11/2026)
//
// O que corrige, e por quê:
//   As notícias de acidente da etapa 12 saíram como
//   "Acidente com pil_0027: piloto sai ileso", com 2026 no cartão.
//   Causas MEDIDAS: (1) o mapa de nomes do hook lia o campo `nome`, que NÃO
//   existe em `drivers` (os campos são `display_name` e `driver_id`), então
//   todo nome caía no id cru; (2) a chave e o ano vinham de
//   `season.season_year`, mas a coleção `seasons` usa `year` — o valor gravado
//   foi o texto "undefined".
//
//   O hook já foi corrigido (v0.0.624). Esta migração reescreve as notícias
//   antigas. Escopo estrito: só títulos que contêm "Acidente com pil_".
//
// Nota de implementação: usa a API de records do PocketBase
// (app.findRecordsByFilter / getString / set / app.save). A primeira tentativa
// com DynamicModel + db.newQuery falhou com "missing shape data".

migrate(
  (app) => {
    // Mapa driver_id -> display_name, lido do próprio catálogo.
    const nomes = {}
    try {
      const drvs = app.findRecordsByFilter('drivers', '', '', 500, 0)
      for (const d of drvs) {
        const curto = d.getString('driver_id')
        const nome = d.getString('display_name') || d.getString('nome') || ''
        if (curto && nome) nomes[curto] = nome
      }
    } catch (e) {
      // Sem catálogo a migração não deve travar o deploy.
    }

    // Nome do circuito e ano correto, por etapa.
    const pistas = {}
    const anos = {}
    try {
      const evs = app.findRecordsByFilter('season_events', '', '', 500, 0)
      for (const e of evs) {
        const r = Number(e.get('round')) || 0
        if (!r) continue
        pistas[r] = e.getString('track_name') || ''
        const ano = Number(e.get('season_year'))
        if (ano) anos[r] = ano
      }
    } catch (e) {
      /* opcional */
    }
    const anoAtual = 2026

    let corrigidas = 0
    try {
      const noticias = app.findRecordsByFilter(
        'paddock_news',
        'headline ~ "Acidente com pil_"',
        '',
        500,
        0,
      )

      for (const n of noticias) {
        const tituloAtual = n.getString('headline') || ''
        const idCru = (tituloAtual.match(/pil_[0-9]+/) || [''])[0]
        if (!idCru) continue
        const etapa = Number(n.get('round_number')) || 0
        const nome = nomes[idCru] || idCru
        const pista = pistas[etapa] || ''
        const titulo = 'Acidente com ' + nome + (pista ? ' em ' + pista : '') + ': piloto sai ileso'

        n.set('headline', titulo)
        if (!pista) {
          // mantém o campo como está quando a pista é desconhecida
        } else {
          n.set('track_name', pista)
        }
        const ano = anos[etapa] || 0
        if (ano) n.set('season_year', ano)
        try {
          n.set('driver_name', nome)
        } catch (e) {
          /* campo pode não existir em versão antiga */
        }

        try {
          app.save(n)
          corrigidas++
        } catch (e) {
          /* uma notícia com problema não deve parar as outras */
        }
      }
    } catch (e) {
      // Sem notícias a corrigir: a migração termina normalmente.
    }

    console.log('[NEWS-FIX-05] notícias de acidente corrigidas: ' + corrigidas)
  },
  (app) => {
    // Down: no-op de propósito. Reverter reintroduziria o título quebrado
    // ("Acidente com pil_0027"), que é justamente o defeito.
  },
)
