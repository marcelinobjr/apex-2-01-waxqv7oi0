// pocketbase/hooks/news_unread.js
// APEX GP Manager 2.0 — NEWS-AUTO-01 (13/11/2026)
//
// ROTA ÚNICA: GET /backend/v1/news/unread?career_id=... — alimenta a bolinha
// vermelha do menu.
//
// "Nova" é relativa a `career_state.news_last_seen_at`: quantas notícias foram
// publicadas depois do último momento em que o jogador abriu a página.
// Sem marca de leitura (carreira antiga), devolve 0 — não acende bolinha
// eterna por causa das notícias históricas.
//
// REGRAS DE PLATAFORMA: uma routerAdd por arquivo, nenhum onRecord* aqui,
// helpers inline, resposta por c.json(status, obj).

// Caminho próprio (ver comentário em news_sync.js): o antigo
// /backend/v1/news/unread continua respondendo no pod com corpo vazio.
routerAdd('GET', '/backend/v1/paddock/unread', (c) => {
  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id
  const careerId = String(c.requestInfo().query.career_id || '').trim()
  if (!careerId) return c.json(400, { error: 'career_id é obrigatório' })

  const app = $app
  let total = 0
  try {
    total = app.countRecords('paddock_news', 'career_id = "' + careerId + '"')
  } catch (e) {
    total = 0
  }
  // MEDIDO EM 13/11: countRecords devolveu 0 numa carreira com 71 notícias.
  // Plano B: contar pela própria listagem, que é a leitura comprovada.
  if (!total) {
    try {
      total = app.findRecordsByFilter(
        'paddock_news',
        'career_id = "' + careerId + '"',
        '',
        500,
        0,
      ).length
    } catch (e) {
      total = 0
    }
  }

  let lastSeen = ''
  try {
    const states = app.findRecordsByFilter(
      'career_state',
      'career_id = "' + careerId + '"',
      '',
      1,
      0,
    )
    if (states.length > 0) {
      lastSeen = String(states[0].getString('news_last_seen_at') || '')
    }
  } catch (e) {
    lastSeen = ''
  }

  if (!lastSeen) {
    // Carreira que nunca abriu a tela: TUDO é novidade. É o comportamento
    // pedido pelo dono — a bolinha precisa acender quando existe notícia que
    // ele ainda não viu. Ao abrir a página, `news_last_seen_at` é gravado pelo
    // app e a bolinha zera.
    return c.json(200, { total: total, unread: total, lastSeenAt: '' })
  }

  let naoLidas = 0
  try {
    naoLidas = app.countRecords(
      'paddock_news',
      'career_id = "' + careerId + '" && published_at > "' + lastSeen + '"',
    )
  } catch (e) {
    naoLidas = 0
  }
  if (!naoLidas) {
    try {
      naoLidas = app.findRecordsByFilter(
        'paddock_news',
        'career_id = "' + careerId + '" && published_at > "' + lastSeen + '"',
        '',
        500,
        0,
      ).length
    } catch (e) {
      naoLidas = 0
    }
  }

  return c.json(200, { total: total, unread: naoLidas, lastSeenAt: lastSeen })
})
