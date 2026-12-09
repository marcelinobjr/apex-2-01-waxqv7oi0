// scripts/run_css_recovery_v0306.mjs — APEX 2.01 F1A-VIS-REC-02
// Objetivo: extrair o conteúdo dos CSS da página /equipe/carro no commit a77dec8
// (v0.0.306) para node_modules/.vis_rec_306/, para comparação seletor por seletor.
//
// Estratégias em ordem:
//  1. binário git + rev-parse/show (raiz e diretórios pais, homedir)
//  2. fallback manual: parse direto de .git (HEAD/refs/packed-refs, loose objects via
//     zlib builtin, packfiles v2 com índice v2, deltas OFS/REF) — sem binário git
//  3. se o commit não existir localmente, tenta git fetch dos remotes (fase C)
//  4. se tudo falhar, encerra com código distinto por fase, SEM restauração especulativa
import { rm, mkdir, writeFile, readFile, readdir } from 'node:fs/promises'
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

// ---------- utilidades git manuais (sem binário git) ----------

let manualGitDir = null
const packCache = []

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
    for (const gp of [path.join(base, '.git'), base]) {
      try {
        const st = await readFile(path.join(gp, 'HEAD'), 'utf8')
        if (st.trim()) {
          console.log(`[manual] .git localizado: ${gp} (HEAD=${st.trim()})`)
          manualGitDir = gp
          return true
        }
      } catch {
        // tenta próximo
      }
    }
  }
  return false
}

function readHeader(data) {
  const nul = data.indexOf(0)
  return { header: data.slice(0, nul).toString('utf8'), body: data.slice(nul + 1) }
}

function readLooseSync(sha) {
  if (!manualGitDir) return null
  // chamado apenas de contexto sync; cache preenchido no pré-scan assíncrono
  return readLooseSync.cache && readLooseSync.cache[sha] ? readLooseSync.cache[sha] : null
}
readLooseSync.cache = {}

function parsePackIdxV2(idx) {
  const entries = idx.readUInt32BE(8 * 255 + 4)
  const fanoutEnd = 8 * 256
  const bigTableStart = fanoutEnd
  const smallTableStart = bigTableStart + entries * 20
  const crcTableStart = smallTableStart + entries * 4
  const offsets = new Map()
  for (let i = 0; i < entries; i++) {
    const sha = idx.slice(bigTableStart + i * 20, bigTableStart + i * 20 + 20).toString('hex')
    let off = idx.readUInt32BE(smallTableStart + i * 4)
    if (off & 0x80000000) {
      const j = off & 0x7fffffff
      off = idx.readUInt32BE(crcTableStart + j * 4)
    }
    offsets.set(sha, off)
  }
  return offsets
}

function readPackObject(pack, offset, seen) {
  const data = pack.data
  let byte = data[offset]
  const typeBits = (byte >> 4) & 7
  let pos = offset + 1
  while (byte & 0x80) byte = data[pos++]
  if (typeBits === 6) {
    let b = data[pos++]
    let baseOff = b & 0x7f
    while (b & 0x80) {
      b = data[pos++]
      baseOff = ((baseOff + 1) << 7) | (b & 0x7f)
    }
    const base = readPackObject(pack, offset - baseOff, seen)
    if (!base) return null
    return { type: base.type, body: applyDelta(base.body, inflateSync(data.slice(pos))) }
  }
  if (typeBits === 7) {
    const baseSha = data.slice(pos, pos + 20).toString('hex')
    pos += 20
    if (seen.has(baseSha)) return null
    seen.add(baseSha)
    let base = pack.offsets.has(baseSha)
      ? readPackObject(pack, pack.offsets.get(baseSha), seen)
      : null
    if (!base) {
      const loose = readLooseSync(baseSha)
      if (loose) base = readHeader(loose)
    }
    if (!base) return null
    return { type: base.type, body: applyDelta(base.body, inflateSync(data.slice(pos))) }
  }
  const types = { 1: 'commit', 2: 'tree', 3: 'blob', 4: 'tag' }
  if (!types[typeBits]) return null
  return { type: types[typeBits], body: inflateSync(data.slice(pos)) }
}

function applyDelta(base, delta) {
  let pos = 0
  const rv = () => {
    let r = 0,
      s = 0,
      b
    do {
      b = delta[pos++]
      r |= (b & 0x7f) << s
      s += 7
    } while (b & 0x80)
    return r
  }
  rv()
  const resultSize = rv()
  const out = Buffer.alloc(resultSize)
  let outPos = 0
  while (pos < delta.length) {
    const op = delta[pos++]
    if (op & 0x80) {
      let off = 0,
        size = 0
      if (op & 0x01) off |= delta[pos++]
      if (op & 0x02) off |= delta[pos++] << 8
      if (op & 0x04) off |= delta[pos++] << 16
      if (op & 0x08) off |= delta[pos++] << 24
      if (op & 0x10) size |= delta[pos++]
      if (op & 0x20) size |= delta[pos++] << 8
      if (op & 0x40) size |= delta[pos++] << 16
      if (size === 0) size = 0x10000
      base.copy(out, outPos, off, off + size)
      outPos += size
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
    names = await readdir(pdir)
  } catch {
    return
  }
  for (const n of names.filter((x) => x.endsWith('.idx'))) {
    try {
      const idxBuf = await readFile(path.join(pdir, n))
      const packBuf = await readFile(path.join(pdir, n.replace(/\.idx$/, '.pack')))
      const offsets = parsePackIdxV2(idxBuf)
      packCache.push({ data: packBuf, offsets })
      console.log(`[manual] pack ${n}: ${offsets.size} entradas no índice.`)
    } catch (e) {
      console.log(`[manual] pack ${n} não carregado: ${e.message}`)
    }
  }
}

async function readObject(sha) {
  if (!/^[0-9a-f]{40}$/.test(sha)) return null
  try {
    const p = path.join(manualGitDir, 'objects', sha.slice(0, 2), sha.slice(2))
    return readHeader(inflateSync(await readFile(p)))
  } catch {
    // não é loose; tenta packs
  }
  for (const pack of packCache) {
    const offset = pack.offsets.get(sha)
    if (offset !== undefined) return readPackObject(pack, offset, new Set())
  }
  return null
}

async function resolveHead() {
  const head = (await readFile(path.join(manualGitDir, 'HEAD'), 'utf8')).trim()
  if (!head.startsWith('ref: ')) return head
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

// ---------- fase principal ----------

async function main() {
  const probeGit = run('git', ['--version'], PROJECT_ROOT)
  console.log(`[git] binário git: ${probeGit.ok ? probeGit.out.trim() : 'INDISPONÍVEL'}`)

  let gitDir = null
  if (probeGit.ok) {
    const candidates = [PROJECT_ROOT]
    let dir = PROJECT_ROOT
    for (let i = 0; i < 6; i++) {
      dir = path.dirname(dir)
      if (dir === path.dirname(dir)) break
      candidates.push(dir)
    }
    candidates.push(os.homedir())
    for (const base of candidates) {
      const probe = run('git', ['-C', base, 'rev-parse', '--show-toplevel'], base)
      if (probe.ok && probe.out.trim()) {
        gitDir = probe.out.trim()
        break
      }
    }
    if (!gitDir) {
      console.log(
        '[git] binário git presente, mas nenhum repositório localizado (raiz, pais, homedir).',
      )
      return 3
    }
  }

  if (gitDir) {
    // Fase A/B/C via binário git
    console.log(`[git] repositório localizado: ${gitDir}`)
    const log = run('git', ['-C', gitDir, 'log', '--oneline', '-20'], gitDir)
    console.log(`[git log]\n${log.ok ? log.out : 'falhou: ' + log.err}`)
    let show = run('git', ['-C', gitDir, 'show', '--no-patch', '--format=%H %s', COMMIT], gitDir)
    if (!show.ok) {
      console.log(`[commit] ${COMMIT} NÃO encontrado no repo local.`)
      const remotes = run('git', ['-C', gitDir, 'remote', '-v'], gitDir)
      console.log(`[remotes]\n${remotes.ok ? remotes.out || '(nenhum)' : 'falhou: ' + remotes.err}`)
      if (remotes.ok && remotes.out.trim()) {
        const first = remotes.out.split('\n')[0].split('\t')[0]
        console.log(`[fetch] tentando git fetch ${first} ${COMMIT}...`)
        const fetched = run('git', ['-C', gitDir, 'fetch', first, COMMIT], gitDir)
        console.log(fetched.ok ? '[fetch] ok' : `[fetch] falhou: ${fetched.err.split('\n')[0]}`)
        show = run('git', ['-C', gitDir, 'show', '--no-patch', '--format=%H %s', COMMIT], gitDir)
        if (!show.ok) {
          console.log('[commit] continua ausente mesmo após fetch.')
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
        await writeFile(path.join(OUT_DIR, path.basename(f)), res.out, 'utf8')
        console.log(`[extraído] ${f} (${res.out.length} bytes)`)
        any = true
      } else {
        console.log(`[AUSENTE no ${COMMIT}] ${f} :: ${res.err.split('\n')[0]}`)
      }
    }
    return any ? 0 : 5
  }

  // ---------- fallback manual (sem binário git) ----------
  console.log('[manual] fallback de leitura direta do .git (sem binário git).')
  if (!(await findGitDir())) {
    console.log('[manual] nenhum .git localizado (raiz, pais, homedir, bare).')
    return 3
  }
  await ensurePackCache()
  const headSha = await resolveHead()
  console.log(`[manual] HEAD = ${headSha}`)
  if (!headSha) return 3

  // varre histórico do HEAD e todas as refs à procura do commit alvo
  let target = null
  let cursor = headSha
  const subjects = []
  for (let i = 0; i < 300 && cursor; i++) {
    if (cursor.startsWith(COMMIT)) {
      target = cursor
      break
    }
    const obj = await readObject(cursor)
    if (!obj || obj.type !== 'commit') break
    const msg = obj.body.toString('utf8')
    if (subjects.length < 30) {
      const subject =
        msg.split('\n').find((l) => l && !/^(tree|parent|author|committer|gpgsig) /.test(l)) ||
        '(sem assunto)'
      subjects.push(`${cursor.slice(0, 7)} ${subject}`)
    }
    const pm = msg.match(/^parent ([0-9a-f]{40})/m)
    cursor = pm ? pm[1] : null
  }
  console.log(`[manual] histórico a partir do HEAD (até 30):\n${subjects.join('\n')}`)
  if (!target) {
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
    console.log(`[manual] commit ${COMMIT} NÃO localizado (histórico do HEAD + refs varridos).`)
    return 4
  }
  console.log(`[manual] commit alvo: ${target}`)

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
      if (!treeObj || treeObj.type !== 'tree') break
      const body = treeObj.body
      let pos = 0
      let found = false
      while (pos < body.length) {
        const sp = body.indexOf(0x20, pos)
        const nul = body.indexOf(0, sp + 1)
        const name = body.slice(sp + 1, nul).toString('utf8')
        const sha = body.slice(nul + 1, nul + 21).toString('hex')
        pos = nul + 21
        if (name === parts[i]) {
          if (i === parts.length - 1) {
            blobSha = sha
          } else {
            tree = sha
          }
          found = true
          break
        }
      }
      if (!found) break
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
    await writeFile(path.join(OUT_DIR, path.basename(f)), blob.body)
    console.log(`[extraído] ${f} (${blob.body.length} bytes)`)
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
