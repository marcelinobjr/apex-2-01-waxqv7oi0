// pocketbase/hooks/news_sync.js
// APEX GP Manager 2.0 — NEWS-AUTO-01 (13/11/2026)
//
// ROTA ÚNICA: POST /backend/v1/news/sync — publica as notícias que faltam.
//
// Gera notícia a partir de fatos JÁ GRAVADOS na carreira. Nada é inventado:
//   - resultado homologado do evento  -> vencedor, pódio, abandono (volta e
//     motivo), maior recuperação, situação da equipe do jogador;
//   - driver_contracts               -> transferência;
//   - driverLifecycles RETIRED       -> aposentadoria;
//   - team_morale                    -> nota de moral da equipe.
//
// Idempotente por `source_key` (índice único career_id + source_key).
//
// REGRAS DE PLATAFORMA (aprendidas na marra neste projeto):
//   - UMA routerAdd por arquivo; NENHUM onRecord* neste arquivo.
//   - Cada callback roda em pool próprio: helpers declarados DENTRO dele.
//   - Corpo de POST: c.requestInfo().body. Usuário: c.auth.
//   - `sort` com dois campos separados por vírgula é 400: um por vez.
//   - Resposta: return c.json(status, obj) — retornar objeto puro devolve
//     corpo vazio com 200.

// Caminho próprio: o antigo /backend/v1/news/sync ficou servido por um hook
// removido do repositório que ainda responde no pod e devolve corpo vazio.
// Um caminho novo evita colisão e permite provar qual código respondeu.
routerAdd('POST', '/backend/v1/paddock/sync', (c) => {
  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id
  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '').trim()
  if (!careerId) return c.json(400, { error: 'career_id é obrigatório' })

  const app = $app
  const now = new Date().toISOString()

  function norm(s) {
    return String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
  }

  let career
  try {
    career = app.findRecordById('careers', careerId)
  } catch (e) {
    return c.json(404, { error: 'Carreira não encontrada' })
  }
  const role = String(authRecord.get('role') || '')
  const isAdmin = role === 'SUPERADMIN' || role === 'admin'
  if (!isAdmin && String(career.get('user_id') || '') !== userId) {
    return c.json(403, { error: 'Carreira de outro usuário' })
  }

  // ---------- catálogos para dar nome a id ----------
  const driverNames = {}
  try {
    const drivers = app.findRecordsByFilter('drivers', '', '', 500, 0)
    for (const d of drivers) {
      // DRIVER-NAME-01 (14/11/2026) — MEDIDO: a coleção `drivers` NÃO tem campo
      // `nome`. Os campos reais são `display_name` ("Alba Larsen") e `driver_id`
      // ("pil_0045"). Ler `nome` devolvia '' para os 188 pilotos, o mapa ficava
      // vazio e toda notícia caía no id cru: "Acidente com pil_0027".
      const nome = d.getString('display_name') || d.getString('nome') || d.getString('name') || ''
      if (!nome) continue
      driverNames[d.id] = nome
      // O resultado/recibo referencia pelo id curto (`pil_0027`), não pelo id
      // interno do registro: os dois apontam para o mesmo nome.
      const alt = d.getString('driver_id')
      if (alt) driverNames[alt] = nome
    }
  } catch (e) {
    /* catálogo indisponível: usa o nome que o resultado já traz */
  }
  const teamNames = {}
  try {
    const teams = app.findRecordsByFilter('teams', '', '', 300, 0)
    for (const t of teams) {
      const nome = t.getString('display_name') || t.getString('nome') || ''
      teamNames[t.id] = nome
      const alt = t.getString('team_id')
      if (alt) teamNames[alt] = nome
    }
  } catch (e) {
    /* ignora */
  }
  // DRIVER-NAME-02 (19/11/2026): novatos gerados (`gen_*`) NÃO existem na
  // coleção `drivers` — o registro deles vive em
  // `career_state.contracts_ledger.generatedRookies`. Sem este bloco, o mapa
  // acima não resolvia o id e a notícia de acidente saía com o id cru
  // ("Acidente com gen_86d890_2026_0001 em Albert Park Circuit..."). As
  // functions `lerJson`/`reparar` são hoisted no escopo deste callback, então
  // podem ser usadas aqui.
  try {
    const stNome = app.findFirstRecordByFilter('career_state', 'career_id = "' + careerId + '"')
    const ledgerN = lerJson(stNome, 'contracts_ledger') || {}
    const rookiesN = Array.isArray(ledgerN.generatedRookies) ? ledgerN.generatedRookies : []
    for (const r of rookiesN) {
      if (!r || !r.id) continue
      const nomeR = reparar(String(r.name || r.driverName || r.displayName || r.fullName || ''))
      if (nomeR && !driverNames[String(r.id)]) driverNames[String(r.id)] = nomeR
    }
  } catch (e) {
    /* sem ledger de novatos: os nomes vêm do que o próprio fato já traz */
  }
  // DRIVER-NAME-01: a coleção `drivers` usa o campo `nome`. O mapa abaixo corta
  // em 500 registros e hoje são 188, mas se crescer o nome de alguém fica de
  // fora e a notícia volta a mostrar o id. Esta função busca sob demanda e
  // memoriza — custo zero quando o mapa já resolveu.
  // Ano da temporada: a coleção `seasons` usa o campo `year` (NÃO
  // `season_year`, que não existe). É a única fonte correta do ano do evento.
  const anoPorTemporada = {}
  try {
    const temporadas = app.findRecordsByFilter(
      'seasons',
      'career_id = "' + careerId + '"',
      '',
      50,
      0,
    )
    for (const s of temporadas) {
      anoPorTemporada[s.id] = Number(s.get('year')) || 0
    }
  } catch (e) {
    /* sem temporadas: cai no ano da carreira */
  }
  function anoDaTemporada(seasonId) {
    return anoPorTemporada[String(seasonId || '')] || 0
  }

  const nomesCache = {}
  function nomeDePiloto(id) {
    const chave = String(id || '')
    if (!chave) return ''
    if (driverNames[chave]) return driverNames[chave]
    if (nomesCache[chave] !== undefined) return nomesCache[chave]
    let achado = ''
    try {
      // O recibo usa o id curto (`pil_0027`), que NÃO é o id do registro:
      // busca primeiro por `driver_id`.
      try {
        const rec = app.findFirstRecordByFilter('drivers', 'driver_id = "' + chave + '"')
        achado = rec.getString('display_name') || ''
      } catch (e1) {
        try {
          const rec2 = app.findRecordById('drivers', chave)
          achado = rec2.getString('display_name') || rec2.getString('nome') || ''
        } catch (e2) {
          achado = ''
        }
      }
    } catch (e) {
      achado = ''
    }
    nomesCache[chave] = achado
    return achado
  }

  const circuitNames = {}
  try {
    const cs = app.findRecordsByFilter('circuits', '', '', 300, 0)
    for (const x of cs) {
      circuitNames[x.id] = x.getString('nome') || x.getString('name') || ''
      const alt = x.getString('circuit_id')
      if (alt) circuitNames[alt] = circuitNames[x.id]
    }
  } catch (e) {
    /* ignora */
  }

  // REPARO DE ACENTUAÇÃO (medido 13/11): o próprio `homologatedResult` guarda o
  // nome duplamente codificado ("Rafael CÃ¢mara" em vez de "Câmara"), então a
  // notícia herdava o defeito. Aqui o texto é reparado na escrita — só quando o
  // padrão de mojibake aparece, senão a string passa intacta.
  function reparar(s) {
    const txt = String(s === null || s === undefined ? '' : s)
    if (!txt) return ''
    if (txt.indexOf('Ã') === -1 && txt.indexOf('Â') === -1) return txt
    try {
      const bytes = []
      for (let i = 0; i < txt.length; i++) {
        const code = txt.charCodeAt(i)
        if (code > 255) return txt
        bytes.push(code)
      }
      const dec = decodeURIComponent(escape(String.fromCharCode.apply(null, bytes)))
      return dec || txt
    } catch (e) {
      return txt
    }
  }

  const nomePiloto = (item) =>
    reparar(item.driverName || driverNames[item.driverId] || item.driverId || 'Piloto')

  // NEWS-DETAILS-02: resolvedores para as linhas de classificação da temporada
  // (drivers_standings / constructors_standings), que podem trazer o nome vazio
  // ou o id cru. Ordem: catálogo da carreira -> nome persistido -> id.
  function nomeDeStandingsPiloto(x) {
    return reparar(driverNames[x.driverId] || x.driverName || x.driverId || 'Piloto')
  }
  function nomeDeStandingsEquipe(x) {
    return reparar(teamNames[x.teamId] || x.teamName || x.teamCode || x.teamId || 'Equipe')
  }

  // ---------- chaves já publicadas ----------
  // NEWS-FIX-12: o mesmo fato já foi gravado com duas gerações de chave. A
  // "família" normaliza as duas para a mesma string, então a deduplicação
  // sobrevive a qualquer combinação de backfill antigo e hook novo.
  //   RACE_RESULT_2027_R12  ==  RACE_MAIN_2027_12
  //   RACE_DNF_12_pil_0009  ==  RACE_DNF_2027_12_pil_0009
  function familiaDaChave(k) {
    let m = String(k || '').match(/^RACE_(?:MAIN|RESULT)_(\d{4})_R?(\d+)$/)
    if (m) return 'RACEMAIN_' + m[1] + '_' + m[2]
    m = String(k || '').match(/^RACE_TEAM_(\d{4})_R?(\d+)$/)
    if (m) return 'RACETEAM_' + m[1] + '_' + m[2]
    m = String(k || '').match(/^RACE_COMEBACK_(\d{4})_R?(\d+)$/)
    if (m) return 'RACECOMEBACK_' + m[1] + '_' + m[2]
    // Abandono: o ano não entra (a chave antiga não tinha), só etapa + piloto.
    m = String(k || '').match(/^RACE_DNF_(?:\d{4}_)?(\d+)_(.+)$/)
    if (m) return 'RACEDNF_' + m[1] + '_' + m[2]
    return ''
  }
  const jaFamilias = {}
  const jaPublicadas = {}
  try {
    const existentes = app.findRecordsByFilter(
      'paddock_news',
      'career_id = "' + careerId + '"',
      '',
      2000,
      0,
    )
    for (const n of existentes) {
      const k = n.getString('source_key')
      jaPublicadas[k] = true
      // NEWS-FIX-11/12 (14/11/2026) — MEDIDO: o feed tem DUAS gerações de chave
      // para a mesma notícia (o backfill antigo gravou `RACE_RESULT_<ano>_R<n>`,
      // `RACE_DNF_<n>_<drv>`, e o hook grava `RACE_MAIN_<ano>_<n>`). Dedupe por
      // chave exata recriava tudo: 103 duplicatas. Agora registro a FAMÍLIA de
      // cada notícia e o `publicar` consulta a família, não a string.
      const fam = familiaDaChave(k)
      if (fam) jaFamilias[fam] = true
    }
  } catch (e) {
    /* o índice único ainda protege */
  }

  // MEDIDO EM 13/11: `record.get()` devolve campo JSON como BYTES (array de
  // números), não como objeto. Ler com get() fazia o hook enxergar 0 eventos
  // homologados numa carreira com 48. A leitura certa é getString + JSON.parse.
  function lerJson(rec, campo) {
    try {
      const cru = rec.getString(campo)
      if (!cru) return null
      const v = JSON.parse(cru)
      return v && typeof v === 'object' ? v : null
    } catch (e) {
      return null
    }
  }

  const newsCol = app.findCollectionByNameOrId('paddock_news')
  const criadas = []

  function publicar(n) {
    const key = String(n.source_key || '')
    if (!key || jaPublicadas[key]) return false
    // Família já publicada por uma geração anterior de chave: não duplica.
    const famNova = familiaDaChave(key)
    if (famNova && jaFamilias[famNova]) return false
    const rec = new Record(newsCol)
    rec.set('career_id', careerId)
    rec.set('user_id', userId)
    rec.set('season_year', Number(n.season_year) || 2026)
    rec.set('category', n.category || 'F1')
    rec.set('news_type', n.news_type || 'GENERAL')
    rec.set('headline', reparar(n.headline).slice(0, 200))
    if (n.body) rec.set('body', reparar(n.body).slice(0, 2000))
    if (n.round_number) rec.set('round_number', Number(n.round_number))
    if (n.track_name) rec.set('track_name', reparar(n.track_name).slice(0, 120))
    if (n.driver_id) rec.set('driver_id', String(n.driver_id).slice(0, 40))
    if (n.driver_name) rec.set('driver_name', reparar(n.driver_name).slice(0, 80))
    if (n.team_id) rec.set('team_id', String(n.team_id).slice(0, 40))
    if (n.team_name) rec.set('team_name', reparar(n.team_name).slice(0, 80))
    if (n.position) rec.set('position', Number(n.position))
    rec.set('severity', n.severity || 'NORMAL')
    rec.set('source_key', key)
    if (n.payload) rec.set('payload', n.payload)
    rec.set('published_at', now)
    try {
      app.save(rec)
      jaPublicadas[key] = true
      criadas.push(n.headline)
      return true
    } catch (e) {
      jaPublicadas[key] = true
      return false
    }
  }

  // ---------- 1. eventos homologados ----------
  let eventos = []
  try {
    eventos = app.findRecordsByFilter(
      'season_events',
      'career_id = "' + careerId + '"',
      'round',
      300,
      0,
    )
  } catch (e) {
    eventos = []
  }

  let corridas = 0
  for (const ev of eventos) {
    const results = lerJson(ev, 'results')
    if (!results) continue
    const homolog = results.homologatedResult
    if (!homolog || !Array.isArray(homolog.classification)) continue
    const cls = homolog.classification
    if (cls.length === 0) continue

    const round = Number(ev.get('round')) || 0
    // 14/11/2026 — MEDIDO no banco real: a carreira tem DUAS temporadas
    // (2026 e 2027) e 24 eventos em CADA, com os mesmos números de etapa.
    // `season_events.season_year` está VAZIO em todos os 48 eventos; o ano vive
    // na temporada, ligada por `season_id`. Ler só `event.round` misturava as
    // duas temporadas: a corrida da R12 mostrava o vencedor da R12 de 2026 como
    // se fosse a de 2027, e as notícias de acidente caíam todas em 2026.
    // O ano vem da TEMPORADA do evento, e só no fim do catálogo da carreira.
    const seasonYear =
      Number(ev.get('season_year')) ||
      anoDaTemporada(ev.getString('season_id')) ||
      Number(career.getInt('current_year')) ||
      2026
    const circuitId = homolog.circuitId || ev.getString('circuit_id') || ''
    // CIRCUIT-NAME-01 (14/11/2026): a notícia tem de dizer o NOME do circuito,
    // não só a etapa. O `homolog.circuitId` vem vazio no resultado homologado,
    // então o nome tem de sair do próprio evento (`track_name`) e, se faltar,
    // do catálogo. Antes: `circuitNames['']` -> '' e o título saía sem pista.
    const trackName =
      circuitNames[circuitId] ||
      ev.getString('track_name') ||
      reparar(ev.getString('track_name')) ||
      ''
    corridas++

    const ordenado = cls.slice().sort((a, b) => (a.position || 99) - (b.position || 99))
    const vencedor = ordenado[0]
    const podio = ordenado.filter((x) => x.classified && (Number(x.position) || 99) <= 3)

    publicar({
      // A chave TEM de incluir o ano: sem ele, a R12 de 2026 e a de 2027
      // colidem e só uma notícia de resultado é publicada para as duas.
      source_key: 'RACE_MAIN_' + seasonYear + '_' + round,
      season_year: seasonYear,
      category: 'F1',
      news_type: 'RACE_RESULT',
      headline:
        nomePiloto(vencedor) +
        ' vence' +
        (trackName ? ' em ' + trackName : '') +
        ' (R' +
        round +
        ')',
      body:
        (podio.length > 1
          ? 'Pódio: ' + podio.map((x) => (x.position || '?') + 'º ' + nomePiloto(x)).join(' · ')
          : '') +
        (vencedor.fastestLapS
          ? '\nMelhor volta: ' + Number(vencedor.fastestLapS).toFixed(3) + 's.'
          : ''),
      round_number: round,
      track_name: trackName,
      driver_id: vencedor.driverId || '',
      driver_name: nomePiloto(vencedor),
      team_id: vencedor.teamId || '',
      team_name: teamNames[vencedor.teamId] || vencedor.teamName || '',
      position: 1,
      severity: 'DESTAQUE',
      payload: { podiumDriverIds: podio.map((x) => x.driverId) },
    })

    // NEWS-DETAILS-02 (14/11/2026): notícia de PÓDIO — os três primeiros
    // colocados, cada um com a equipe. Chave própria (RACE_PODIUM_): não colide
    // com a do vencedor nem com a da equipe do jogador, e o índice único
    // career_id + source_key garante que recuperar/homologar o evento de novo
    // não duplique a notícia.
    const podioTop3 = ordenado.filter(
      (x) => x.classified !== false && (Number(x.position) || 99) <= 3,
    )
    if (podioTop3.length === 3) {
      publicar({
        source_key: 'RACE_PODIUM_' + seasonYear + '_' + round,
        season_year: seasonYear,
        category: 'F1',
        news_type: 'RACE_RESULT',
        headline:
          'Pódio' +
          (trackName ? ' em ' + trackName : ' da etapa R' + round) +
          ': ' +
          podioTop3.map((x) => nomePiloto(x)).join(', '),
        body: podioTop3
          .map((x) => {
            const equipe = teamNames[x.teamId] || x.teamName || ''
            return (
              (x.position || '?') +
              'º ' +
              nomePiloto(x) +
              (equipe ? ' (' + reparar(equipe) + ')' : '')
            )
          })
          .join('\n'),
        round_number: round,
        track_name: trackName,
        driver_id: podioTop3[0].driverId || '',
        driver_name: nomePiloto(podioTop3[0]),
        team_id: podioTop3[0].teamId || '',
        team_name: teamNames[podioTop3[0].teamId] || podioTop3[0].teamName || '',
        position: 1,
        severity: 'DESTAQUE',
        payload: {
          podium: podioTop3.map((x) => ({
            position: x.position || null,
            driverId: x.driverId || '',
            driverName: nomePiloto(x),
            teamName: reparar(teamNames[x.teamId] || x.teamName || ''),
          })),
        },
      })
    }

    // abandonos — um por piloto, com volta e motivo reais
    for (const item of ordenado) {
      const st = String(item.classificationStatus || '').toUpperCase()
      const saiu = st === 'NC' || st === 'DNF' || item.classified === false
      if (!saiu) continue
      const motivo = item.dnfReason || 'Abandono'
      publicar({
        source_key: 'RACE_DNF_' + seasonYear + '_' + round + '_' + (item.driverId || 'x'),
        season_year: seasonYear,
        category: 'F1',
        news_type: 'RACE_RESULT',
        headline:
          nomePiloto(item) +
          ' abandona' +
          (trackName ? ' em ' + trackName : '') +
          (item.dnfLap ? ' (volta ' + item.dnfLap + ')' : ''),
        body: 'Motivo: ' + motivo + '.',
        round_number: round,
        track_name: trackName,
        driver_id: item.driverId || '',
        driver_name: nomePiloto(item),
        team_id: item.teamId || '',
        team_name: teamNames[item.teamId] || item.teamName || '',
        position: item.position || 0,
        severity: 'NORMAL',
        payload: {
          dnfLap: item.dnfLap || null,
          dnfReason: motivo,
          // Abandono NÃO é lesão. O jogo não tem modelo de lesão hoje; a
          // notícia não pode afirmar o que o dado não contém.
          injured: false,
        },
      })
    }

    // maior recuperação (só quando o resultado traz a posição de largada)
    let salto = null
    for (const item of ordenado) {
      if (!item.classified) continue
      const pos = Number(item.position) || 99
      const grid = Number(item.gridPosition) || 0
      if (grid > 0 && pos > 0 && grid - pos >= 5) {
        if (!salto || grid - pos > salto.ganho) salto = { item, ganho: grid - pos, grid, pos }
      }
    }
    if (salto) {
      publicar({
        source_key: 'RACE_COMEBACK_' + seasonYear + '_' + round,
        season_year: seasonYear,
        category: 'F1',
        news_type: 'RACE_RESULT',
        headline:
          'Remontada: ' +
          nomePiloto(salto.item) +
          ' sai de ' +
          salto.grid +
          'º para ' +
          salto.pos +
          'º',
        body: 'Ganho de ' + salto.ganho + ' posições' + (trackName ? ' em ' + trackName : '') + '.',
        round_number: round,
        track_name: trackName,
        driver_id: salto.item.driverId || '',
        driver_name: nomePiloto(salto.item),
        position: salto.pos,
        severity: 'NOTA',
      })
    }

    // situação da equipe do jogador na prova
    const meus = ordenado.filter((x) => x.isPlayerTeam)
    if (meus.length > 0) {
      const pontos = meus.reduce((s, x) => s + (Number(x.points) || 0), 0)
      publicar({
        source_key: 'RACE_TEAM_' + seasonYear + '_' + round,
        season_year: seasonYear,
        category: 'F1',
        news_type: 'RACE_RESULT',
        headline:
          'Sua equipe soma ' +
          pontos +
          ' ponto' +
          (pontos === 1 ? '' : 's') +
          (trackName ? ' em ' + trackName : ''),
        body: meus
          .map(
            (x) =>
              (x.position ? x.position + 'º ' : 'NC ') +
              nomePiloto(x) +
              ' (' +
              (Number(x.points) || 0) +
              ' pts)',
          )
          .join(' · '),
        round_number: round,
        track_name: trackName,
        severity: pontos > 0 ? 'DESTAQUE' : 'NORMAL',
      })
    }

    // NEWS-DETAILS-02 (14/11/2026): SPRINT — vencedor e pódio com marcador
    // "Sprint" para não serem confundidos com os da corrida principal. Lê o
    // artefato homologado da Sprint (homologatedSprintResult) gravado pelo
    // fechamento; nada é recalculado. Chaves próprias (SPRINT_*) e índice único
    // de source_key: recuperar o evento não publica de novo.
    try {
      const sprintHom = results.homologatedSprintResult
      const sprintStatus = String((sprintHom && sprintHom.status) || '').toUpperCase()
      if (
        sprintHom &&
        Array.isArray(sprintHom.classification) &&
        sprintHom.classification.length > 0 &&
        sprintStatus.indexOf('HOMOLOG') === 0
      ) {
        const sprintCls = sprintHom.classification
          .slice()
          .sort((a, b) => (a.position || 99) - (b.position || 99))
        const sprintVencedor = sprintCls[0]
        const sprintPodio = sprintCls.filter(
          (x) => x.classified !== false && (Number(x.position) || 99) <= 3,
        )
        publicar({
          source_key: 'SPRINT_MAIN_' + seasonYear + '_' + round,
          season_year: seasonYear,
          category: 'F1',
          news_type: 'SPRINT',
          headline:
            'Sprint: ' +
            nomePiloto(sprintVencedor) +
            ' vence' +
            (trackName ? ' em ' + trackName : '') +
            ' (R' +
            round +
            ')',
          body:
            sprintPodio.length > 1
              ? 'Pódio da Sprint: ' +
                sprintPodio.map((x) => (x.position || '?') + 'º ' + nomePiloto(x)).join(' · ')
              : '',
          round_number: round,
          track_name: trackName,
          driver_id: sprintVencedor.driverId || '',
          driver_name: nomePiloto(sprintVencedor),
          team_id: sprintVencedor.teamId || '',
          team_name: teamNames[sprintVencedor.teamId] || sprintVencedor.teamName || '',
          position: 1,
          severity: 'DESTAQUE',
        })
        if (sprintPodio.length === 3) {
          publicar({
            source_key: 'SPRINT_PODIUM_' + seasonYear + '_' + round,
            season_year: seasonYear,
            category: 'F1',
            news_type: 'SPRINT',
            headline: 'Pódio da Sprint' + (trackName ? ' em ' + trackName : ' da etapa R' + round),
            body:
              sprintPodio
                .map((x) => {
                  const equipe = teamNames[x.teamId] || x.teamName || ''
                  return (
                    (x.position || '?') +
                    'º ' +
                    nomePiloto(x) +
                    (equipe ? ' (' + reparar(equipe) + ')' : '')
                  )
                })
                .join('\n') + '\n(Resultado da corrida Sprint.)',
            round_number: round,
            track_name: trackName,
            driver_id: sprintPodio[0].driverId || '',
            driver_name: nomePiloto(sprintPodio[0]),
            team_id: sprintPodio[0].teamId || '',
            team_name: teamNames[sprintPodio[0].teamId] || sprintPodio[0].teamName || '',
            position: 1,
            severity: 'NORMAL',
            payload: {
              isSprint: true,
              podium: sprintPodio.map((x) => ({
                position: x.position || null,
                driverId: x.driverId || '',
                driverName: nomePiloto(x),
                teamName: reparar(teamNames[x.teamId] || x.teamName || ''),
              })),
            },
          })
        }
      }
    } catch (e) {
      /* sem Sprint homologada nesta etapa: nada a publicar */
    }

    // NEWS-DETAILS-02 (14/11/2026): CLASSIFICAÇÃO DO CAMPEONATO — top 3 de
    // pilotos e de equipes ao fim de cada etapa. Lê o campeonato JÁ APURADO na
    // temporada (drivers_standings / constructors_standings): nenhum ponto é
    // recalculado aqui. Chave própria (RACE_STANDINGS_*) e índice único de
    // source_key: idempotente na recuperação do evento.
    try {
      const temporadaId = ev.getString('season_id')
      if (temporadaId) {
        const temporada = app.findRecordById('seasons', temporadaId)
        const topPilotos = (lerJson(temporada, 'drivers_standings') || [])
          .slice()
          .sort((a, b) => (Number(b.points) || 0) - (Number(a.points) || 0))
          .slice(0, 3)
        const topEquipes = (lerJson(temporada, 'constructors_standings') || [])
          .slice()
          .sort((a, b) => (Number(b.points) || 0) - (Number(a.points) || 0))
          .slice(0, 3)
        if (topPilotos.length === 3) {
          publicar({
            source_key: 'RACE_STANDINGS_DRV_' + seasonYear + '_' + round,
            season_year: seasonYear,
            category: 'F1',
            news_type: 'RACE_RESULT',
            headline:
              'Campeonato de pilotos após ' +
              (trackName || 'R' + round) +
              ': ' +
              nomeDeStandingsPiloto(topPilotos[0]) +
              ' lidera',
            body:
              'Top 3 do campeonato de pilotos:\n' +
              topPilotos
                .map(
                  (x, i) =>
                    i +
                    1 +
                    'º ' +
                    nomeDeStandingsPiloto(x) +
                    ' — ' +
                    (Number(x.points) || 0) +
                    ' pts',
                )
                .join('\n'),
            round_number: round,
            track_name: trackName,
            driver_id: topPilotos[0].driverId || '',
            driver_name: nomeDeStandingsPiloto(topPilotos[0]),
            position: 1,
            severity: 'NOTA',
          })
        }
        if (topEquipes.length === 3) {
          publicar({
            source_key: 'RACE_STANDINGS_TEAM_' + seasonYear + '_' + round,
            season_year: seasonYear,
            category: 'F1',
            news_type: 'RACE_RESULT',
            headline:
              'Campeonato de equipes após ' +
              (trackName || 'R' + round) +
              ': ' +
              nomeDeStandingsEquipe(topEquipes[0]) +
              ' lidera',
            body:
              'Top 3 do campeonato de equipes:\n' +
              topEquipes
                .map(
                  (x, i) =>
                    i +
                    1 +
                    'º ' +
                    nomeDeStandingsEquipe(x) +
                    ' — ' +
                    (Number(x.points) || 0) +
                    ' pts',
                )
                .join('\n'),
            round_number: round,
            track_name: trackName,
            team_id: topEquipes[0].teamId || '',
            team_name: nomeDeStandingsEquipe(topEquipes[0]),
            position: 1,
            severity: 'NOTA',
          })
        }
      }
    } catch (e) {
      /* temporada indisponível: a etapa fica sem notícia de classificação */
    }
  }

  // ---------- 2. transferências ----------
  try {
    const contratos = app.findRecordsByFilter(
      'driver_contracts',
      'career_id = "' + careerId + '"',
      '-created',
      400,
      0,
    )
    for (const ct of contratos) {
      if (String(ct.getString('contract_status')) !== 'ACTIVE') continue
      const inicio = Number(ct.getInt('start_season')) || 0
      const anoAtual = Number(career.getInt('current_year')) || 2026
      if (inicio < anoAtual) continue
      const driverId = ct.getString('driver_id')
      const teamId = ct.getString('team_id')
      // DRIVER-NAME-02: `nomeDePiloto` cobre também os `gen_*` (via ledger).
      const nome = reparar(nomeDePiloto(driverId) || driverId)
      const equipe = reparar(teamNames[teamId] || teamId)
      publicar({
        source_key: 'CONTRACT_' + driverId + '_' + teamId + '_' + inicio,
        season_year: inicio,
        category: 'F1',
        news_type: 'TRANSFER',
        headline: nome + ' assina com ' + equipe,
        body:
          'Vínculo de ' +
          inicio +
          ' a ' +
          (ct.getInt('end_season') || '?') +
          ' como ' +
          ct.getString('role') +
          '.',
        driver_id: driverId,
        driver_name: nome,
        team_id: teamId,
        team_name: equipe,
        severity: 'NORMAL',
      })
    }
  } catch (e) {
    /* sem contratos */
  }

  // ---------- 2b. LESÕES (INJURY-SYSTEM-01 + pós-acidente) ----------
  // Três notícias distintas, todas derivadas do que o fechamento da etapa já
  // gravou (recibo INJURY_ROLL_* por piloto + injuryLedger). Nada é decidido
  // aqui — a notícia só reporta o dado.
  //
  //   ACIDENTE   -> todo acidente com avaliação de lesão, INCLUSIVE quando o
  //                 piloto sai ileso (o dono quer a notícia dizendo que está bem).
  //   SUBSTITUTO -> quando o time escalou quem assume o cockpit.
  //   RETORNO    -> quando o piloto fica apto de novo.
  try {
    const statesInj = app.findRecordsByFilter(
      'career_state',
      'career_id = "' + careerId + '"',
      '',
      1,
      0,
    )
    if (statesInj.length > 0) {
      const stateInj = statesInj[0]
      const ledgerInj = lerJson(stateInj, 'contracts_ledger') || {}
      const inj = ledgerInj.injuryLedger || {}
      const ativos = inj.active || {}
      const historico = Array.isArray(inj.history) ? inj.history : []
      const todas = historico.length > 0 ? historico : Object.keys(ativos).map((k) => ativos[k])

      // Mapa (etapa+ano+piloto) -> lesão registrada, para casar com o recibo.
      const lesaoPorChave = {}
      // INJURY-NEWS-01: lesões já noticiadas pelo recibo de acidente, para a
      // notícia genérica de lesão não repetir a mesma informação duas vezes.
      const cobertosPorRecibo = {}
      for (const i of todas) {
        if (!i || !i.driverId) continue
        lesaoPorChave[i.injuredAtSeason + '_R' + i.injuredAtRound + '_' + i.driverId] = i
      }

      // --- 2b.1 ACIDENTE COM AVALIAÇÃO DE LESÃO (inclusive ileso) ---
      // A fonte é o recibo: ele existe para TODA avaliação, tenha havido lesão
      // ou não. É o único lugar onde "saiu ileso" fica provado.
      try {
        // MEDIDO: o recibo por piloto é gravado com action_type INJURY_DECISION
        // e a chave INJURY_ROLL_<career>_<ano>_R<etapa>_<piloto>. Filtrar por
        // action_type = "INJURY_ROLL" devolvia ZERO e nenhuma notícia de
        // acidente saía — nem a de ileso nem a de lesionado.
        const recibos = app.findRecordsByFilter(
          'career_receipts',
          'career_id = "' +
            careerId +
            '" && action_type = "INJURY_DECISION" && idempotency_key ~ "INJURY_ROLL_"',
          '-created',
          500,
          0,
        )
        for (const r of recibos) {
          const p = lerJson(r, 'payload') || {}
          const drvId = String(p.driverId || '')
          if (!drvId) continue
          const ano = Number(p.seasonYear) || 0
          const etapa = Number(p.round) || 0
          // O payload do recibo não carrega ano/etapa em todas as versões:
          // usa a chave do idempotency_key como reserva.
          const chaveRec = String(r.getString('idempotency_key') || '')
          const m = chaveRec.match(/_Y?(\d{4})_R(\d+)_/)
          const etapaFinal = etapa || (m ? Number(m[2]) : 0)
          // O recibo gravado antes da correção pode ter "undefined" na chave;
          // nesse caso o ano vem do evento daquela etapa (logo abaixo).
          let anoFinal = ano || (m ? Number(m[1]) : 0) || 0
          if (!anoFinal && etapaFinal) {
            try {
              const ev = app.findFirstRecordByFilter(
                'season_events',
                'career_id = "' + careerId + '" && round = ' + etapaFinal,
              )
              anoFinal = Number(ev.get('season_year')) || Number(career.getInt('current_year')) || 0
            } catch {
              anoFinal = Number(career.getInt('current_year')) || 0
            }
          }
          if (!etapaFinal) continue
          const lesao = lesaoPorChave[anoFinal + '_R' + etapaFinal + '_' + drvId] || null
          // DRIVER-NAME-01 (14/11/2026)/DRIVER-NAME-02 (19/11/2026): o recibo
          // traz só o id e a notícia saía com o id cru no título. Ordem de
          // resolução: mapa do catálogo -> nome no próprio recibo ->
          // nomeDePiloto (que agora cobre também os `gen_*` via ledger).
          const nomeBruto =
            driverNames[drvId] || String(p.driverName || '') || nomeDePiloto(drvId) || drvId
          const nome = reparar(nomeBruto)
          const motivo = reparar(String(p.reason || ''))
          // Nome do circuito daquela etapa, para a notícia de acidente não
          // dizer só "R12" (pedido do dono, 14/11/2026).
          let pistaAcidente = ''
          try {
            const evAc = app.findFirstRecordByFilter(
              'season_events',
              'career_id = "' + careerId + '" && round = ' + etapaFinal,
            )
            pistaAcidente =
              evAc.getString('track_name') || circuitNames[evAc.getString('circuit_id')] || ''
          } catch {
            pistaAcidente = ''
          }

          if (p.injured === true && lesao) {
            cobertosPorRecibo[anoFinal + '_R' + etapaFinal + '_' + drvId] = true
            const grav =
              lesao.severity === 'GRAVE'
                ? 'grave'
                : lesao.severity === 'MODERADA'
                  ? 'moderada'
                  : 'leve'
            publicar({
              source_key: 'ACCIDENT_INJ_' + drvId + '_' + anoFinal + '_R' + etapaFinal,
              season_year: anoFinal,
              category: 'F1',
              news_type: 'GENERAL',
              headline:
                'Acidente com ' +
                nome +
                (pistaAcidente ? ' em ' + pistaAcidente : '') +
                ': lesão ' +
                grav +
                ', fora até a etapa ' +
                lesao.returnsAtRound,
              body:
                'Motivo: ' +
                motivo +
                '.\n' +
                'Avaliação médica: lesão ' +
                grav +
                '.\n' +
                'Previsão de retorno: etapa ' +
                lesao.returnsAtRound +
                ' de ' +
                lesao.returnsAtSeason +
                '.' +
                (lesao.isPlayerTeam
                  ? '\nÉ o seu piloto: escolha o substituto no fim de semana.'
                  : ''),
              round_number: etapaFinal,
              driver_id: drvId,
              driver_name: nome,
              team_id: lesao.teamId || '',
              team_name: reparar(lesao.teamName),
              severity: lesao.severity === 'GRAVE' ? 'DESTAQUE' : 'NORMAL',
              payload: {
                injured: true,
                severity: lesao.severity,
                returnsAtRound: lesao.returnsAtRound,
                injuredAtRound: etapaFinal,
              },
            })
          } else {
            // Ilesso: a notícia precisa dizer isso de forma explícita.
            publicar({
              source_key: 'ACCIDENT_OK_' + drvId + '_' + anoFinal + '_R' + etapaFinal,
              season_year: anoFinal,
              category: 'F1',
              news_type: 'GENERAL',
              headline:
                'Acidente com ' +
                nome +
                (pistaAcidente ? ' em ' + pistaAcidente : '') +
                ': piloto sai ileso',
              body:
                'Motivo: ' +
                motivo +
                '.\n' +
                'Avaliação médica: sem lesão. ' +
                nome +
                ' está bem e segue no cockpit na próxima etapa.',
              round_number: etapaFinal,
              track_name: pistaAcidente,
              driver_id: drvId,
              driver_name: nome,
              severity: 'NOTA',
              payload: { injured: false },
            })
          }
        }
      } catch (e) {
        /* sem recibos: segue para a notícia de lesão abaixo */
      }

      // --- 2b.2 LESÃO (mantida: cobre carreira antiga sem recibo) ---
      for (const i of todas) {
        if (!i || !i.driverId) continue
        // Já anunciada pela notícia de acidente acima: não repete.
        if (cobertosPorRecibo[i.injuredAtSeason + '_R' + i.injuredAtRound + '_' + i.driverId]) {
          continue
        }
        const grav =
          i.severity === 'GRAVE' ? 'grave' : i.severity === 'MODERADA' ? 'moderada' : 'leve'
        publicar({
          source_key: 'INJURY_' + i.driverId + '_' + i.injuredAtSeason + '_R' + i.injuredAtRound,
          season_year: i.injuredAtSeason,
          category: 'F1',
          news_type: 'GENERAL',
          headline:
            reparar(i.driverName || nomeDePiloto(i.driverId) || i.driverId) +
            ' lesionado (' +
            grav +
            ') — retorna na etapa ' +
            i.returnsAtRound,
          body:
            'Motivo: ' +
            reparar(i.reason) +
            '.\nPrevisão de retorno: etapa ' +
            i.returnsAtRound +
            ' de ' +
            i.returnsAtSeason +
            '.' +
            (i.isPlayerTeam ? '\nÉ o seu piloto: escolha o substituto no fim de semana.' : ''),
          round_number: i.injuredAtRound,
          driver_id: i.driverId,
          driver_name: reparar(i.driverName || nomeDePiloto(i.driverId) || i.driverId),
          team_id: i.teamId || '',
          team_name: reparar(i.teamName),
          severity: i.severity === 'GRAVE' ? 'DESTAQUE' : 'NORMAL',
          payload: {
            severity: i.severity,
            returnsAtRound: i.returnsAtRound,
            returnsAtSeason: i.returnsAtSeason,
            injuredAtRound: i.injuredAtRound,
          },
        })
      }

      // --- 2b.3 SUBSTITUTO QUE ASSUMIU O COCKPIT ---
      // Registro: o motor grava as resoluções em `injuryResolutionLog`
      // (weekendProgress) e as escolhas em `injurySubstitutes`. Lê os dois.
      try {
        const subs = ledgerInj.injurySubstitutes || {}
        for (const lesionado of Object.keys(subs)) {
          const substituto = String(subs[lesionado] || '')
          if (!substituto) continue
          const l = ativos[lesionado] || lesaoPorChave[lesionado]
          const nomeSub = reparar(nomeDePiloto(substituto) || substituto)
          const nomeLes = reparar(
            (l && l.driverName) || nomeDePiloto(lesionado) || driverNames[lesionado] || lesionado,
          )
          const ehReserva = String((ledgerInj.reserveDriver || {}).driverId || '') === substituto
          publicar({
            source_key: 'SUB_' + lesionado + '_' + substituto,
            season_year: Number(career.getInt('current_year')) || 2026,
            category: 'F1',
            news_type: 'GENERAL',
            headline: nomeSub + ' assume o cockpit de ' + nomeLes,
            body:
              (ehReserva
                ? 'O reserva ' + nomeSub + ' é promovido ao carro de ' + nomeLes + '.'
                : 'Piloto de teste ' +
                  nomeSub +
                  ' assume o carro de ' +
                  nomeLes +
                  ', com penalidade de adaptação no ritmo.') +
              (l ? '\n' + nomeLes + ' retorna na etapa ' + l.returnsAtRound + '.' : ''),
            driver_id: substituto,
            driver_name: nomeSub,
            severity: 'NORMAL',
            payload: { replacedDriverId: lesionado, isReserve: ehReserva },
          })
        }
      } catch (e) {
        /* sem escolha gravada: nada a anunciar */
      }

      // --- 2b.4 RETORNO (cura) ---
      // Notícia publicada quando o piloto deixa `active` e continua no histórico,
      // ou seja: a janela de recuperação fechou.
      for (const i of todas) {
        if (!i || !i.driverId) continue
        const aindaAtivo = Boolean(ativos[i.driverId])
        if (aindaAtivo) continue
        publicar({
          source_key: 'RETURN_' + i.driverId + '_' + i.injuredAtSeason + '_R' + i.injuredAtRound,
          season_year: i.returnsAtSeason,
          category: 'F1',
          news_type: 'GENERAL',
          headline:
            reparar(i.driverName || nomeDePiloto(i.driverId) || i.driverId) +
            ' está de volta e corre na etapa ' +
            i.returnsAtRound,
          body:
            'Recuperação concluída após a lesão ' +
            (i.severity === 'GRAVE' ? 'grave' : i.severity === 'MODERADA' ? 'moderada' : 'leve') +
            '.\nRetorna na etapa ' +
            i.returnsAtRound +
            ' de ' +
            i.returnsAtSeason +
            '.',
          round_number: i.returnsAtRound,
          driver_id: i.driverId,
          driver_name: reparar(i.driverName || nomeDePiloto(i.driverId) || i.driverId),
          team_id: i.teamId || '',
          team_name: reparar(i.teamName),
          severity: 'NORMAL',
          payload: { returnedAtRound: i.returnsAtRound },
        })
      }
    }
  } catch (e) {
    /* sem ledger de lesão: nada a publicar */
  }

  // ---------- 2c. JANELA DE CONTRATOS (CONTRACT-WINDOW-01) ----------
  // Lê os recibos CONTRACT_DECISION_* gravados no fechamento da etapa que abriu
  // a janela da segunda metade. Publica renovação, recusa e proposta pendente.
  // Nada é decidido aqui — a decisão já foi tomada e está no recibo.
  try {
    const recibosCw = app.findRecordsByFilter(
      'career_receipts',
      'career_id = "' + careerId + '" && action_type = "CONTRACT_WINDOW_DECISION"',
      '-created',
      400,
      0,
    )
    for (const r of recibosCw) {
      const p = lerJson(r, 'payload') || {}
      const drvId = String(p.driverId || '')
      if (!drvId) continue
      const nome = reparar(nomeDePiloto(drvId) || drvId)
      const kind = String(p.kind || '')
      const efetiva = Number(p.effectiveSeason) || 0
      const salario = Number(p.salaryAnnual) || 0
      const timeNome = reparar(teamNames[String(p.teamId || '')] || String(p.teamId || ''))

      let manchete = ''
      let corpo = ''
      let severidade = 'NORMAL'
      let cwType = 'TRANSFER'
      if (kind === 'AI_RENEWED') {
        manchete = nome + ' renova com a ' + timeNome
        corpo =
          'Acordo fechado para ' +
          efetiva +
          '.' +
          (salario ? '\nSalário: US$ ' + salario.toLocaleString('en-US') + ' por ano.' : '')
        severidade = 'DESTAQUE'
      } else if (kind === 'PLAYER_OFFER_PENDING') {
        manchete = nome + ' procura a direção para renovar'
        corpo =
          'Último ano de contrato. Pedido: US$ ' +
          salario.toLocaleString('en-US') +
          ' por ano a partir de ' +
          efetiva +
          '.\nA decisão é da direção da sua equipe.'
        severidade = 'DESTAQUE'
        cwType = 'GENERAL'
      } else if (kind === 'RENEW_REFUSED') {
        manchete = nome + ' não deve continuar na ' + timeNome
        corpo = 'A equipe já avalia o mercado para ' + efetiva + '.'
        severidade = 'NOTA'
      } else {
        continue
      }

      publicar({
        source_key: 'CONTRACT_' + kind + '_' + drvId + '_' + efetiva,
        season_year: Number(p.seasonYear) || Number(career.getInt('current_year')) || 2026,
        category: 'F1',
        news_type: cwType,
        headline: manchete,
        body: corpo,
        driver_id: drvId,
        driver_name: nome,
        team_id: String(p.teamId || ''),
        team_name: timeNome,
        severity: severidade,
        payload: { kind, effectiveSeason: efetiva, salaryAnnual: salario, morale: p.morale },
      })
    }
  } catch (e) {
    /* sem janela de contratos: nada a publicar */
  }

  // ---------- 3. aposentadorias + moral ----------
  try {
    const states = app.findRecordsByFilter(
      'career_state',
      'career_id = "' + careerId + '"',
      '',
      1,
      0,
    )
    if (states.length > 0) {
      const ledger = lerJson(states[0], 'contracts_ledger')
      const anoAtual = Number(career.getInt('current_year')) || 2026
      if (ledger && typeof ledger === 'object') {
        const lifecycles = ledger.driverLifecycles || {}
        for (const driverId of Object.keys(lifecycles)) {
          const lc = lifecycles[driverId] || {}
          if (String(lc.status || '') !== 'RETIRED') continue
          publicar({
            source_key: 'RETIREMENT_' + driverId,
            season_year: anoAtual,
            category: 'F1',
            news_type: 'RETIREMENT',
            headline: (driverNames[driverId] || driverId) + ' anuncia aposentadoria',
            body:
              lc.seasonsCompleted !== undefined
                ? 'Encerrou a carreira após ' + lc.seasonsCompleted + ' temporada(s).'
                : 'Encerrou a carreira.',
            driver_id: driverId,
            driver_name: driverNames[driverId] || driverId,
            severity: 'DESTAQUE',
            payload: { seasonsCompleted: lc.seasonsCompleted || null },
          })
        }
      }
      const moral = Number(states[0].getInt('team_morale'))
      if (Number.isFinite(moral) && moral > 0) {
        publicar({
          source_key: 'MORALE_' + anoAtual,
          season_year: anoAtual,
          category: 'GERAL',
          news_type: 'GENERAL',
          headline: 'Moral da equipe em ' + moral + '%',
          body:
            moral >= 80
              ? 'Clima muito positivo no box.'
              : moral >= 60
                ? 'Clima estável.'
                : moral >= 40
                  ? 'Clima tenso no box.'
                  : 'Clima crítico — a equipe sente a pressão.',
          severity: 'NOTA',
        })
      }
    }
  } catch (e) {
    /* sem estado */
  }

  // ---------- 4. reparo das manchetes já publicadas com acento quebrado ----------
  // Self-healing: as notícias antigas herdaram o mojibake do resultado de origem.
  // Aqui elas são corrigidas na mesma passada, sem migração e sem apagar nada.
  let reparadas = 0
  try {
    const todas = app.findRecordsByFilter(
      'paddock_news',
      'career_id = "' + careerId + '"',
      '',
      2000,
      0,
    )
    for (const n of todas) {
      const h = n.getString('headline') || ''
      const b = n.getString('body') || ''
      const nh = reparar(h)
      const nb = reparar(b)
      if (nh !== h || nb !== b) {
        n.set('headline', nh)
        if (b) n.set('body', nb)
        try {
          app.save(n)
          reparadas++
        } catch (e) {
          /* falha em uma notícia não interrompe o resto */
        }
      }
    }
  } catch (e) {
    /* sem permissão/catálogo: segue */
  }

  return c.json(200, {
    ok: true,
    careerId: careerId,
    corridas: corridas,
    criadas: criadas.length,
    reparadas: reparadas,
    manchetes: criadas.slice(0, 15),
  })
})
