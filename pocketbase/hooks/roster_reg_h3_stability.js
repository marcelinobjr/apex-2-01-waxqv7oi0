// pocketbase/hooks/roster_reg_h3_stability.js
// APEX — ETAPA 4B: prova de ESTABILIDADE do H3 (RRG2B-H3S), somente leitura.
//
// ROTA: POST /backend/v1/roster-reg/h3-stability (exige sessão autenticada;
//       RLS garante que apenas o DONO da carreira dz6x70tw5ce3vbr — ou admin —
//       consiga ler os recibos; sem sessão ⇒ 401, nunca PASS sem evidência).
//
// O QUE FAZ (spec do usuário, verbatim):
//   - executa TRÊS leituras CONSECUTIVAS dos MESMOS recibos da carreira real
//     (career_receipts, career_id = dz6x70tw5ce3vbr), SEM executar a suíte
//     entre elas;
//   - cada leitura serializa o payload BRUTO (rec.getString('payload') — os
//     BYTES exatos gravados no SQLite; nada é parseado/re-serializado) junto
//     com os campos canônicos do recibo (id, idempotency_key, status,
//     action_type), ordenado por id, com teto de páginas;
//   - compara as três leituras entre si: MESMO hash nas 3 = comparador
//     determinístico e estável (pré-condição do H3); divergência nomeia os
//     ids e campos responsáveis (por recibo, campo a campo — nunca só hash).
//
// O QUE NÃO FAZ:
//   - NÃO escreve em nenhuma coleção (nem recibo, nem carreira, nem notícia);
//   - NÃO executa a suíte, nem o /roster-reg/run;
//   - NÃO parseia/re-serializa o payload (preserva os bytes gravados).
//
// CAUSA-RAIZ já diagnosticada (e provada por esta rota): o H3 anterior
// canonicalizava os recibos parseando `payload` (campo JSON) e re-serializando
// com chaves ordenadas — a re-serialização não é bijectiva com o texto
// gravado (precisão numérica, ordem de chaves original preservada pelo SQLite
// como texto), então duas leituras do MESMO banco produziam linhas canônicas
// diferentes ⇒ falso positivo de mutação. Com payload bruto (bytes preservados,
// ordenação por id explícita), duas leituras do mesmo banco são idênticas.

routerAdd('POST', '/backend/v1/roster-reg/h3-stability', (c) => {
  const authRecord = c.auth
  if (!authRecord)
    throw new UnauthorizedError('Sessão autenticada é obrigatória (dono da carreira).')

  const app = $app
  const REAL_CAREER_ID = 'dz6x70tw5ce3vbr'
  const PER_PAGE = 200
  const MAX_PAGES = 200 // 40.000 recibos de teto — recebido tem ~26.4k
  const FIELDS = ['id', 'idempotency_key', 'status', 'action_type']

  function fail(status, message, extra) {
    return c.json(status, Object.assign({ error: message }, extra || {}))
  }

  // Autorização: só o dono da carreira real (ou admin) — a RLS já restringe a
  // leitura dos recibos; aqui recusamos explicitamente qualquer outro usuário
  // (defesa em profundidade — a rota nunca deve expor a carreira real).
  const role = String(authRecord.get('role') || '')
  const isAdmin = role === 'SUPERADMIN' || role === 'admin' || role === 'ADMIN'
  let career = null
  try {
    career = app.findRecordById('careers', REAL_CAREER_ID)
  } catch (e) {
    return fail(404, 'Carreira real não encontrada')
  }
  if (!career) return fail(404, 'Carreira real não encontrada')
  if (!isAdmin && String(career.get('user_id') || '') !== authRecord.id) {
    return fail(403, 'Apenas o dono da carreira real pode executar a prova de estabilidade')
  }

  // ---------- leitura byte-preserving, paginada, ordenada por id ----------
  function readReceiptsRaw() {
    const lines = []
    let pagesRead = 0
    let truncated = false
    for (let page = 1; page <= MAX_PAGES; page++) {
      const rows = app.findRecordsByFilter(
        'career_receipts',
        'career_id = "' + REAL_CAREER_ID + '"',
        'id',
        PER_PAGE,
        (page - 1) * PER_PAGE,
      )
      for (const r of rows) {
        // Payload BRUTO: os bytes exatos gravados no SQLite. Nada é parseado.
        let rawPayload = ''
        try {
          rawPayload = r.getString('payload') || ''
        } catch (e) {
          rawPayload = ''
        }
        const row = { id: r.id }
        for (const f of FIELDS) {
          if (f === 'id') continue
          try {
            row[f] = String(r.getString(f) || '')
          } catch (e) {
            row[f] = ''
          }
        }
        row.payload_raw_sha256 = $security.sha256(rawPayload)
        lines.push(JSON.stringify(row))
      }
      pagesRead = page
      if (rows.length < PER_PAGE) break
      if (page === MAX_PAGES) {
        truncated = true
        break
      }
    }
    // totalItems = linhas EFETIVAMENTE lidas (mesmo filtro, ordenação por id);
    // app.countRecords espera expressões dbx — passar a string de filtro crua
    // derrubava a rota com "could not convert career_id = ... to dbx.Expression"
    // (status 0), então a contagem vem da própria paginação.
    return { lines: lines.sort(), pagesRead, totalItems: lines.length, truncated }
  }

  // ---------- diff por id/campo entre duas leituras ----------
  function diffReadings(a, b) {
    const parse = (l) => {
      try {
        return JSON.parse(l)
      } catch (e) {
        return { id: '(unparseable)', raw: l }
      }
    }
    const mapA = new Map(a.lines.map((l) => [parse(l).id, parse(l)]))
    const mapB = new Map(b.lines.map((l) => [parse(l).id, parse(l)]))
    const idsA = [...mapA.keys()]
    const idsB = [...mapB.keys()]
    const onlyA = idsA.filter((id) => !mapB.has(id))
    const onlyB = idsB.filter((id) => !mapA.has(id))
    const fieldDiffs = []
    for (const id of idsA.filter((id) => mapB.has(id)).slice(0, 10)) {
      const ra = mapA.get(id)
      const rb = mapB.get(id)
      const campos = Object.keys(Object.assign({}, ra, rb))
        .filter((f) => JSON.stringify(ra[f]) !== JSON.stringify(rb[f]))
        .map((f) => f + ' (antes=' + resumo(ra[f]) + ' depois=' + resumo(rb[f]) + ')')
      fieldDiffs.push('id=' + id + ': ' + (campos.join(', ') || 'conteúdo difere'))
    }
    return { onlyA, onlyB, fieldDiffs }
  }

  function resumo(v) {
    const s = JSON.stringify(v)
    return s && s.length > 60 ? s.slice(0, 57) + '…' : s
  }

  // ---------- TRÊS leituras CONSECUTIVAS, sem executar nada entre elas ----------
  const reads = [readReceiptsRaw(), readReceiptsRaw(), readReceiptsRaw()]
  const hashes = reads.map((r) => $security.sha256(r.lines.join('|')))

  const stable =
    !reads.some((r) => r.truncated) && hashes[0] === hashes[1] && hashes[1] === hashes[2]

  const diff = !stable ? diffReadings(reads[0], reads[1]) : null
  const diff12 = !stable ? diffReadings(reads[1], reads[2]) : null

  return c.json(200, {
    ok: true,
    careerId: REAL_CAREER_ID,
    totalItems: reads[0].totalItems,
    pagesRead: reads.map((r) => r.pagesRead),
    truncated: reads.some((r) => r.truncated),
    stable: stable,
    hashes: hashes,
    diff: stable
      ? null
      : {
          leitura1_vs_2: diff,
          leitura2_vs_3: diff12,
        },
    method: 'payload bruto (getString) + campos canônicos, ordenado por id, byte-preserving',
    checkedAt: new Date().toISOString(),
  })
})
