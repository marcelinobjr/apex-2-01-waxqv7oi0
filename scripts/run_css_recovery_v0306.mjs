// scripts/run_css_recovery_v0306.mjs — APEX 2.01 F1A-VIS-REC-02
// Localiza o diretório .git do projeto (na raiz, em pais ou via probe com git),
// extrai os CSS da página /equipe/carro no commit a77dec8 (v0.0.306) e grava cópias
// em node_modules/.vis_rec_306/ para comparação seletor por seletor.
// Fallback sem binário git: parse manual de .git (HEAD/refs, packed-refs, zlib de
// loose objects e delta/índice de packfile) via zlib builtin do Node.
// Não altera nenhum arquivo do projeto além de gravar os snapshots fora de src/.
import { rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { inflateSync } from 'node:zlib'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')
const OUT_DIR = path.join(PROJECT_ROOT, 'node_modules', '.vis_rec_306')
const COMMIT = 'a77dec8'
const FILES = [
  'src/design-system/car-engineering-shell.css',
  'src/design-system/car-engineering-body.css',
  'src/design-system/car-engineering.css',
]

function run(cmd, args, cwd) {
  try {
    const out = execFileSync(cmd, args, {
      cwd,
      encoding: 'utf8',
      timeout: 30000,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { ok: true, out }
  } catch (err) {
    return { ok: false, err: (err && err.message) || String(err) }
  }
}

// ---------- Fallback manual (sem binário git) ----------

let manualGitDir = null
const packCache = [] // { data: Buffer, offsets: Map<sha, offset>, idxEntries: [{offset, sha}] } ordenado

function bufIndexOf(buf, str, from = 0) {
  return buf.indexOf(Buffer.from(str, 'utf8'), from)
}

async function findGitDir() {
  const candidates = [PROJECT_ROOT]
  let dir = PROJECT_ROOT
  for (let i = 0; i < 6; i++) {
    dir = path.dirname(dir)
    if (dir === path.dirname(dir)) break
    candidates.push(dir)
  }
  candidates.push(os.homedir())
  for (const base of candidates) {
    const gp = path.join(base, '.git')
    try {
      const st = await readFile(path.join(gp, 'HEAD'), 'utf8')
      if (st.trim()) {
        console.log(`[manual] .git encontrado em: ${gp} (HEAD=${st.trim()})`)
        manualGitDir = gp
        return true
      }
    } catch {
      // continua
    }
    try {
      const st = await readFile(path.join(base, 'HEAD'), 'utf8')
      if (st.trim()) {
        console.log(`[manual] bare repo em: ${base} (HEAD=${st.trim()})`)
        manualGitDir = base
        return true
      }
    } catch {
      // continua
    }
  }
  return false
}

function readLoose(sha) {
  const p = path.join(manualGitDir, 'objects', sha.slice(0, 2), sha.slice(2))
  return readFile(p).then(
    (d) => inflateSync(d),
    () => null,
  )
}

function readHeader(data) {
  const nul = data.indexOf(0)
  const header = data.slice(0, nul).toString('utf8')
  return { header, body: data.slice(nul + 1) }
}

async function readObject(sha) {
  if (!/^[0-9a-f]{40}$/.test(sha)) return null
  const loose = await readLoose(sha)
  if (loose) return readHeader(loose)
  for (const pack of packCache) {
    const offset = pack.offsets.get(sha)
    if (offset === undefined) continue
    return readPackObject(pack, offset, new Set())
  }
  return null
}

function parsePackIdx(idx) {
  const fanoutCount = idx.readUInt32BE(8 * 255)
  const entries = idx.readUInt32BE(8 * 256)
  const bigTableStart = 8 * 256 + fanoutCount * 4
  const smallTableStart = bigTableStart + entries * 20
  const crcTableStart = smallTableStart + entries * 4
  const offsets = new Map()
  const bigOffsets = []
  for (let i = 0; i < entries; i++) {
    const sha = idx.slice(bigTableStart + i * 20, bigTableStart + i * 20 + 20).toString('hex')
    let off = idx.readUInt32BE(smallTableStart + i * 4)
    if (off & 0x80000000) {
      const j = off & 0x7fffffff
      off = idx.readUInt32BE(crcTableStart + j * 4)
      bigOffsets.push(j)
    }
    offsets.set(sha, off)
  }
  return { entries, offsets }
}

function readPackObject(pack, offset, seen) {
  const data = pack.data
  let byte = data[offset]
  const typeBits = (byte >> 4) & 7
  let size = byte & 15
  let shift = 4
  let pos = offset + 1
  while (byte & 0x80) {
    byte = data[pos++]
    size |= (byte & 0x7f) << shift
    shift += 7
  }
  if (typeBits === 6) {
    // OFS_DELTA
    byte = data[pos++]
    let baseOff = byte & 0x7f
    while (byte & 0x80) {
      byte = data[pos++]
      baseOff = ((baseOff + 1) << 7) | (byte & 0x7f)
    }
    const base = readPackObject(pack, offset - baseOff, seen)
    if (!base) return null
    const delta = inflateSync(data.slice(pos))
    return { type: base.type, body: applyDelta(base.body, delta) }
  }
  if (typeBits === 7) {
    // REF_DELTA
    const baseSha = data.slice(pos, pos + 20).toString('hex')
    pos += 20
    if (seen.has(baseSha)) return null
    seen.add(baseSha)
    let base =
      pack.offsets.get(baseSha) !== undefined
        ? readPackObject(pack, pack.offsets.get(baseSha), seen)
        : null
    if (!base) {
      // base pode estar loose
      const loose = readLooseSync(baseSha)
      if (loose) base = readHeader(loose)
    }
    if (!base) return null
    const delta = inflateSync(data.slice(pos))
    return { type: base.type, body: applyDelta(base.body, delta) }
  }
  const types = { 1: 'commit', 2: 'tree', 3: 'blob', 4: 'tag' }
  const type = types[typeBits]
  if (!type) return null
  return { type, body: inflateSync(data.slice(pos)) }
}

function readLooseSync(sha) {
  // chamado de contexto sync dentro do parse de pack: usa cache se disponível
  if (readLooseSync.cache && readLooseSync.cache[sha]) return readLooseSync.cache[sha]
  return null
}

function applyDelta(base, delta) {
  let pos = 0
  function varint() {
    let result = 0
    let shift = 0
    let b
    do {
      b = delta[pos++]
      result |= (b & 0x7f) << shift
      shift += 7
    } while (b & 0x80)
    return result
  }
  varint() // tamanho base (não usado)
  const resultSize = varint()
  const out = Buffer.alloc(resultSize)
  let outPos = 0
  while (pos < delta.length) {
    const op = delta[pos++]
    if (op & 0x80) {
      let copyOff = 0
      let copySize = 0
      if (op & 0x01) copyOff |= delta[pos++]
      if (op & 0x02) copyOff |= delta[pos++] << 8
      if (op & 0x04) copyOff |= delta[pos++] << 16
      if (op & 0x08) copyOff |= delta[pos++] << 24
      if (op & 0x10) copySize |= delta[pos++]
      if (op & 0x20) copySize |= delta[pos++] << 8
      if (op & 0x40) copySize |= delta[pos++] << 16
      if (copySize === 0) copySize = 0x10000
      base.copy(out, outPos, copyOff, copyOff + copySize)
      outPos += copySize
    } else {
      delta.copy(out, outPos, pos, pos + op)
      pos += op
      outPos += op
    }
  }
  return out
}

async function ensurePackCache() {
  if (packCache.length) return
  const pdir = path.join(manualGitDir, 'objects', 'pack')
  let names = []
  try {
    names = (await import('node:fs/promises')).readdirSync
      ? await (async () => {
          const fsMod = await import('node:fs/promises')
          return fsMod.readdir(pdir)
        })()
      : []
  } catch {
    names = []
  }
  for (const n of names) {
    if (!n.endsWith('.idx')) continue
    try {
      const idxBuf = await readFile(path.join(pdir, n))
      const packBuf = await readFile(path.join(pdir, n.replace(/\.idx$/, '.pack')))
      packCache.push({ data: packBuf, offsets: parsePackIdx(idxBuf).offsets })
    } catch (e) {
      console.log(`[manual] pack ${n} não carregado: ${e.message}`)
    }
  }
  console.log(`[manual] ${packCache.length} packfile(s) carregado(s).`)
}

async function resolveHead() {
  const head = (await readFile(path.join(manualGitDir, 'HEAD'), 'utf8')).trim()
  if (head.startsWith('ref: ')) {
    const ref = head.slice(5)
    const direct = await readFile(path.join(manualGitDir, ref), 'utf8').catch(() => null)
    if (direct) return direct.trim()
    const packed = await readFile(path.join(manualGitDir, 'packed-refs'), 'utf8').catch(() => '')
    for (const line of packed.split('\n')) {
      const [sha, name] = line.trim().split(' ')
      if (name === ref) return sha
    }
    return null
  }
  return head
}

// ---------- Fase principal ----------

async function main() {
  const probeGit = run('git', ['--version'], PROJECT_ROOT)
  console.log(`[git] binário git: ${probeGit.ok ? probeGit.out.trim() : 'INDISPONÍVEL'}`)

  if (probeGit.ok) {
    const candidates = [PROJECT_ROOT]
    let dir = PROJECT_ROOT
    for (let i = 0; i < 6; i++) {
      dir = path.dirname(dir)
      if (dir === path.dirname(dir)) break
      candidates.push(dir)
    }
    candidates.push(os.homedir())
    let gitDir = null
    for (const base of candidates) {
      const probe = run('git', ['-C', base, 'rev-parse', '--show-toplevel'], base)
      if (probe.ok && probe.out.trim()) {
        gitDir = probe.out.trim()
        break
      }
    }
    if (!gitDir) {
      console.log(
        '[git] binário git presente, mas nenhum repositório contendo a raiz do projeto foi localizado.',
      )
      return 3
    }
    console.log(`[git] repositório localizado: ${gitDir}`)
    const log = run('git', ['-C', gitDir, 'log', '--oneline', '-20'], gitDir)
    console.log(`[git log]\n${log.ok ? log.out : 'falhou: ' + log.err}`)
    const show = run('git', ['-C', gitDir, 'show', '--no-patch', '--format=%H %s', COMMIT], gitDir)
    if (!show.ok) {
      console.log(`[commit] ${COMMIT} NÃO encontrado no repo local (${gitDir}).`)
      const remotes = run('git', ['-C', gitDir, 'remote', '-v'], gitDir)
      console.log(`[remotes]\n${remotes.ok ? remotes.out || '(nenhum)' : 'falhou: ' + remotes.err}`)
      if (remotes.ok && remotes.out.trim()) {
        const first = remotes.out.split('\n')[0].split('\t')[0]
        console.log(`[fetch] tentando git fetch ${first}...`)
        const fetched = run('git', ['-C', gitDir, 'fetch', first, COMMIT], gitDir)
        console.log(fetched.ok ? '[fetch] ok' : `[fetch] falhou: ${fetched.err.split('\n')[0]}`)
        const retry = run(
          'git',
          ['-C', gitDir, 'show', '--no-patch', '--format=%H %s', COMMIT],
          gitDir,
        )
        if (!retry.ok) {
          console.log(`[commit] ${COMMIT} continua ausente mesmo após fetch.`)
          return 4
        }
      } else {
        return 4
      }
    } else {
      console.log(`[commit] ${show.out.trim()}`)
    }
    await rm(OUT_DIR, { recursive: true, force: true })
    await mkdir(OUT_DIR, { recursive: true })
    let any = false
    for (const f of FILES) {
      const res = run('git', ['-C', gitDir, 'show', `${COMMIT}:${f}`], gitDir)
      if (res.ok) {
        const dest = path.join(OUT_DIR, path.basename(f))
        await writeFile(dest, res.out, 'utf8')
        console.log(`[extraído] ${f} -> ${dest} (${res.out.length} bytes)`)
        any = true
      } else {
        console.log(`[AUSENTE no ${COMMIT}] ${f} :: ${res.err.split('\n')[0]}`)
      }
    }
    return any ? 0 : 5
  }

  // ---------- Fallback manual (sem git) ----------
  console.log('[manual] executando fallback de leitura manual do .git (sem binário git).')
  if (!(await findGitDir())) {
    console.log('[manual] nenhum .git localizado (raiz, pais, homedir, bare).')
    return 3
  }
  await ensurePackCache()
  const headSha = await resolveHead()
  console.log(`[manual] HEAD = ${headSha}`)
  if (!headSha) {
    console.log('[manual] HEAD não resolvido (ref ausente).')
    return 3
  }
  // Histórico recente para diagnóstico
  let cursor = headSha
  const seenCommits = []
  for (let i = 0; i < 25 && cursor; i++) {
    const obj = await readObject(cursor)
    if (!obj || obj.type !== 'commit') break
    const msg = obj.body.toString('utf8')
    const subject =
      msg
        .split('\n')
        .find(
          (l) =>
            l &&
            !l.startsWith('tree ') &&
            !l.startsWith('parent ') &&
            !l.startsWith('author ') &&
            !l.startsWith('committer ') &&
            !l.startsWith('gpgsig'),
        ) || '(sem assunto)'
    seenCommits.push(`${cursor.slice(0, 7)} ${subject}`)
    const pm = msg.match(/^parent ([0-9a-f]{40})/m)
    cursor = pm ? pm[1] : null
  }
  console.log(`[manual] histórico (HEAD): \n${seenCommits.join('\n')}`)

  // 1. caminhar do HEAD em busca do commit alvo (por prefixo)
  let target = null
  cursor = headSha
  for (let i = 0; i < 200 && cursor; i++) {
    if (cursor.startsWith(COMMIT)) {
      target = cursor
      break
    }
    const obj = await readObject(cursor)
    if (!obj || obj.type !== 'commit') break
    const pm = obj.body.toString('utf8').match(/^parent ([0-9a-f]{40})/m)
    cursor = pm ? pm[1] : null
  }
  if (!target) {
    // 2. procurar em todas as refs (packed-refs)
    try {
      const packed = await readFile(path.join(manualGitDir, 'packed-refs'), 'utf8')
      for (const line of packed.split('\n')) {
        const sha = line.trim().split(' ')[0]
        if (sha && sha.startsWith(COMMIT)) {
          target = sha
          break
        }
      }
    } catch {
      // sem packed-refs
    }
  }
  if (!target) {
    console.log(
      `[manual] commit ${COMMIT} NÃO localizado no repositório (histórico do HEAD e packed-refs varridos).`,
    )
    return 4
  }
  console.log(`[manual] commit alvo resolvido: ${target}`)

  // 3. extrair os blobs dos 3 CSS
  const commitObj = await readObject(target)
  const treeSha = commitObj.body.toString('utf8').match(/^tree ([0-9a-f]{40})/m)[1]
  await rm(OUT_DIR, { recursive: true, force: true })
  await mkdir(OUT_DIR, { recursive: true })
  let any = false
  for (const f of FILES) {
    const parts = f.split('/')
    let tree = treeSha
    let blobSha = null
    for (let i = 0; i < parts.length; i++) {
      const treeObj = await readObject(tree)
      if (!treeObj || treeObj.type !== 'tree') {
        blobSha = null
        break
      }
      const body = treeObj.body
      let pos = 0
      let found = false
      while (pos < body.length) {
        const sp = body.indexOf(0x20, pos)
        const mode = body.slice(pos, sp).toString()
        const nul = body.indexOf(0, sp + 1)
        const name = body.slice(sp + 1, nul).toString('utf8')
        const sha = body.slice(nul + 1, nul + 21).toString('hex')
        pos = nul + 21
        if (name === parts[i]) {
          if (i === parts.length - 1) {
            if (mode === '40000') {
              blobSha = null
            } else {
              blobSha = sha
            }
            found = true
          } else {
            tree = sha
            found = true
          }
          break
        }
      }
      if (!found) {
        blobSha = null
        break
      }
    }
    if (!blobSha) {
      console.log(`[AUSENTE no ${COMMIT}] ${f}`)
      continue
    }
    const blob = await readObject(blobSha)
    if (!blob || blob.type !== 'blob') {
      console.log(`[AUSENTE no ${COMMIT}] ${f} (blob não resolvido)`)
      continue
    }
    const dest = path.join(OUT_DIR, path.basename(f))
    await writeFile(dest, blob.body)
    console.log(`[extraído] ${f} -> ${dest} (${blob.body.length} bytes)`)
    any = true
  }
  return any ? 0 : 5
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error('Falha inesperada:', e)
    process.exit(1)
  },
)
