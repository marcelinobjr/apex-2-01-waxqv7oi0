// pocketbase/hooks/brand_assets_upload.js
// APEX-PERF-04: Rota de upload dos assets otimizados (WebP / sprite sheets).
//
// POR QUE INLINE: o PocketBase executa cada callback em uma VM separada — nada de
// topo é acessível em runtime (ReferenceError). Toda a lógica fica no corpo.
//
// POST /backend/v1/brand-assets/upload
//   headers: x-brand-token: <BRAND_UPLOAD_TOKEN>
//   body: { slug, kind, description, filename, mimetype, base64 }
routerAdd('POST', '/backend/v1/brand-assets/upload', (e) => {
  // --- autorização: sessão de admin OU token de serviço
  let autorizado = false
  if (e.auth) {
    const email = String(e.auth.getString('email') || '')
      .toLowerCase()
      .trim()
    const role = String(e.auth.getString('role') || '')
      .toLowerCase()
      .trim()
    if (role === 'superadmin' || role === 'admin') autorizado = true
  }
  if (!autorizado) {
    const esperado = String($os.getenv('BRAND_UPLOAD_TOKEN') || '').trim()
    const recebido = String(e.request.header.get('x-brand-token') || '').trim()
    if (esperado && recebido && esperado === recebido) autorizado = true
  }
  if (!autorizado) {
    return e.json(403, { error: 'forbidden', message: 'Token inválido.' })
  }

  const body = e.requestInfo().body || {}
  const slug = String(body.slug || '').trim()
  const kind = String(body.kind || 'image').trim()
  const b64 = String(body.base64 || '')
  const filename = String(body.filename || slug + '.webp').trim()
  const mimetype = String(body.mimetype || 'image/webp').trim()

  if (!slug || !b64) {
    return e.json(400, { error: 'missing_fields', message: 'slug e base64 obrigatórios.' })
  }

  let bytes
  try {
    const bin = atob(b64)
    bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  } catch (err) {
    return e.json(400, { error: 'bad_base64', message: String(err) })
  }

  let rec = null
  try {
    rec = $app.findFirstRecordByData('brand_assets', 'slug', slug)
  } catch (_) {}
  const novo = !rec
  if (novo) {
    rec = new Record($app.findCollectionByNameOrId('brand_assets'))
  }

  rec.set('slug', slug)
  rec.set('kind', kind)
  if (body.description !== undefined) rec.set('description', String(body.description || ''))

  try {
    rec.set('file', $filesystem.fileFromBytes(bytes, filename, mimetype))
    $app.save(rec)
  } catch (err) {
    return e.json(500, { error: 'save_failed', message: String(err) })
  }

  const base = String(
    $os.getenv('PB_INSTANCE_URL') ||
      'https://apex-gp-manager-20-copy-5c087.shrd01.internal.goskip.dev',
  ).replace(/\/+$/, '')
  const salvo = rec.getString('file')
  // Resolver o id da coleção pelo nome (r.collectionId chega indefinido no Goja)
  let cid = ''
  try {
    cid = String($app.findCollectionByNameOrId('brand_assets').id || '')
  } catch (_) {}

  return e.json(200, {
    success: true,
    novo: novo,
    id: rec.id,
    slug: slug,
    bytes: bytes.length,
    collectionId: cid,
    url: base + '/api/files/' + cid + '/' + rec.id + '/' + encodeURIComponent(salvo),
  })
})

// GET /backend/v1/brand-assets/index  -> mapa slug => url (consumido pelo frontend)
routerAdd('GET', '/backend/v1/brand-assets/index', (e) => {
  const base = String(
    $os.getenv('PB_INSTANCE_URL') ||
      'https://apex-gp-manager-20-copy-5c087.shrd01.internal.goskip.dev',
  ).replace(/\/+$/, '')
  // O id da coleção precisa ser resolvido pelo nome: r.collectionId vem indefinido
  // em alguns contextos do Goja e produz URL /api/files/undefined/... => 404.
  let colId = ''
  try {
    colId = String($app.findCollectionByNameOrId('brand_assets').id || '')
  } catch (_) {}

  let itens = []
  try {
    itens = $app.findRecordsByFilter('brand_assets', '', 'slug', 200, 0)
  } catch (_) {}

  const mapa = {}
  for (const r of itens) {
    const arq = r.getString('file')
    if (!arq) continue
    mapa[r.getString('slug')] = {
      url: base + '/api/files/' + colId + '/' + r.id + '/' + encodeURIComponent(arq),
      kind: r.getString('kind'),
    }
  }
  return e.json(200, { count: Object.keys(mapa).length, collectionId: colId, assets: mapa })
})
