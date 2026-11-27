#!/usr/bin/env node
/**
 * scripts/embed_manifest.js — ASSETS-02 (Fase A) / revisão ASSETS-02A
 *
 * Regenera o bloco embutido da migração `pocketbase/migrations/0016_seed_assets_manifest.js`
 * a partir do CSV canônico `APEX2_catalogos_v01/assets_manifest.csv`.
 *
 * O CSV canônico é a ÚNICA fonte autorizada: nada é escrito no PocketBase sem passar
 * por ele e pela migração idempotente (upsert por asset_id). Rodar este script duas
 * vezes sobre o mesmo CSV produz o mesmo arquivo de migração byte a byte.
 * O CSV NUNCA é alterado aqui — apenas lido, validado (433 registros, 13 colunas,
 * asset_id sem duplicatas) e embutido como array JSON literal.
 *
 * Revisão ASSETS-02A: os três placeholders espalhados do gabarito
 * (%%MANIFEST_SHA256%%, %%MANIFEST_HEADERS%% e %%MANIFEST_ROWS%% dentro de `/*...*`+`/`)
 * foram substituídos por UM único placeholder `%%APEX_MANIFEST_BLOCK%%`, preenchido em
 * uma única substituição com o par sha256/headers/rows. Isso elimina o bug do gabarito
 * original, em que o replace de MANIFEST_ROWS caía DENTRO do comentário e produzia
 * `const MANIFEST_ROWS = [/*<json>*`+`/]` — array vazio em arquivo sintaticamente válido.
 * Aplicado o bloco, o arquivo fica SEM placeholders — rodar sem `--check` de novo falha
 * por design ("nenhum placeholder encontrado"); o caminho idempotente é `--check`.
 *
 * Uso: node scripts/embed_manifest.js [--check]
 *   --check  modo somente-leitura: falha se o bloco embutido divergir do CSV canônico.
 */
import fs from 'node:fs'
import crypto from 'node:crypto'

const MIGRATION = 'pocketbase/migrations/0016_seed_assets_manifest.js'
const CSV_PATH = 'APEX2_catalogos_v01/assets_manifest.csv'

const EXPECTED_HEADERS = [
  'asset_id',
  'category',
  'file_path',
  'mime_type',
  'alt_text',
  'width_px',
  'height_px',
  'asset_version',
  'sha256',
  'source_reference',
  'rights_status',
  'active',
  'notes',
]

function parseCsv(content) {
  const lines = content.split('\n').filter((l) => l.trim().length > 0)
  if (lines.length === 0) return { headers: [], rows: [] }
  const headers = lines[0]
    .replace(/^\uFEFF/, '')
    .split(',')
    .map((h) => h.trim())
  const rows = []
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]
    const row = []
    let insideQuotes = false
    let field = ''
    for (let j = 0; j < line.length; j++) {
      const c = line[j]
      if (c === '"') {
        if (insideQuotes && line[j + 1] === '"') {
          field += '"'
          j++
        } else {
          insideQuotes = !insideQuotes
        }
      } else if (c === ',' && !insideQuotes) {
        row.push(field)
        field = ''
      } else {
        field += c
      }
    }
    row.push(field)
    rows.push(row)
  }
  return { headers, rows }
}

function readCsvValidated() {
  if (!fs.existsSync(CSV_PATH)) {
    throw new Error(`${CSV_PATH} não existe — rode npm run generate-manifest antes.`)
  }
  const csv = fs.readFileSync(CSV_PATH, 'utf8')
  const { headers, rows } = parseCsv(csv)
  if (JSON.stringify(headers) !== JSON.stringify(EXPECTED_HEADERS)) {
    throw new Error(
      `Cabeçalho divergente (esperado 13 colunas canônicas): ${JSON.stringify(headers)}`,
    )
  }
  if (rows.length !== 433) {
    throw new Error(`Manifesto com ${rows.length} registros (esperado 433).`)
  }
  const ids = new Set(rows.map((r) => r[0]))
  if (ids.size !== 433) {
    throw new Error(`asset_id duplicado detectado: ${433 - ids.size} repetições.`)
  }
  for (const r of rows) {
    if (!/^AST-[A-Z]{3}-\d{4}$/.test(r[0])) {
      throw new Error(`asset_id fora do padrão: ${r[0]}`)
    }
  }
  return { csv, headers, rows }
}

/**
 * Extrai o array JSON embutido de uma constante da migração. Como MANIFEST_ROWS é
 * gravado multi-linha (JSON.stringify(rows, null, 2)), o fim do literal é a linha
 * que contém apenas um `]` no primeiro nível de indentação.
 */
function extractEmbeddedConstant(source, constantName) {
  const marker = `const ${constantName} = `
  const start = source.indexOf(marker)
  if (start < 0) return null
  const valueStart = source.indexOf('=', start) + 1
  const raw = source.slice(valueStart)
  const endMatch = /^\]\s*$/m.exec(raw)
  if (!endMatch) return null
  return JSON.parse(raw.slice(0, endMatch.index + endMatch[0].length).trim())
}

function buildBlock(csvSha, headers, rows) {
  return [
    `const MANIFEST_SHA256 = ${JSON.stringify(csvSha)}`,
    '',
    `const MANIFEST_HEADERS = ${JSON.stringify(headers)}`,
    '',
    `const MANIFEST_ROWS = ${JSON.stringify(rows, null, 2)}`,
  ].join('\n')
}

function embedIntoFile(filePath) {
  const targetPath = filePath || MIGRATION
  const { csv, headers, rows } = readCsvValidated()
  const csvSha = crypto.createHash('sha256').update(csv).digest('hex')

  const before = fs.readFileSync(targetPath, 'utf8')
  const block = buildBlock(csvSha, headers, rows)

  let migration = null
  if (before.includes('%%APEX_MANIFEST_BLOCK%%')) {
    migration = before.replace('%%APEX_MANIFEST_BLOCK%%', block)
  } else if (before.includes('const MANIFEST_SHA256 =')) {
    const shaIdx = before.indexOf('const MANIFEST_SHA256 =')
    const countIdx = before.indexOf('\nfunction countAssets', shaIdx)
    if (shaIdx >= 0 && countIdx >= 0) {
      migration = before.slice(0, shaIdx) + block + '\n\n' + before.slice(countIdx).trimStart()
    }
  }

  if (!migration) {
    throw new Error(
      'embed_manifest: nenhum placeholder %%APEX_MANIFEST_BLOCK%% nem bloco anterior em ' +
        targetPath,
    )
  }

  if (migration.includes('%%APEX_MANIFEST_BLOCK%%')) {
    throw new Error(
      'embed_manifest: placeholder %%APEX_MANIFEST_BLOCK%% restante na migração — abortado.',
    )
  }
  fs.writeFileSync(targetPath, migration, 'utf8')

  console.log('embed_manifest: ' + targetPath + ' com o bloco embutido regenerado.')
  console.log(
    '  registros: ' + rows.length + ' | colunas: ' + headers.length + ' | sha256 do CSV: ' + csvSha,
  )
  return { csvSha, rowsCount: rows.length, headersCount: headers.length }
}

function main() {
  const target = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : null
  if (target) {
    embedIntoFile(target)
    return
  }
  embedIntoFile(MIGRATION)
}

export { embedIntoFile, readCsvValidated, buildBlock, parseCsv }

function check() {
  const { csv, headers, rows } = readCsvValidated()
  const csvSha = crypto.createHash('sha256').update(csv).digest('hex')
  const before = fs.readFileSync(MIGRATION, 'utf8')

  const embeddedSha = /const MANIFEST_SHA256 = ["']([0-9a-f]{64})["']/.exec(before)
  if (!embeddedSha || embeddedSha[1] !== csvSha) {
    console.error('ERRO: MANIFEST_SHA256 embutido diverge do SHA-256 do CSV canônico.')
    console.error('  esperado: ' + csvSha)
    console.error('  embutido: ' + (embeddedSha ? embeddedSha[1] : '(ausente)'))
    process.exit(1)
  }

  const headersMatch = /const MANIFEST_HEADERS = (\[[\s\S]*?\])/.exec(before)
  let embeddedHeaders = null
  if (headersMatch) {
    try {
      embeddedHeaders = JSON.parse(headersMatch[1])
    } catch (_) {
      embeddedHeaders = null
    }
  }
  if (!embeddedHeaders || JSON.stringify(embeddedHeaders) !== JSON.stringify(headers)) {
    console.error('ERRO: MANIFEST_HEADERS embutido diverge das 13 colunas canônicas do CSV.')
    process.exit(1)
  }

  let embeddedRows = extractEmbeddedConstant(before, 'MANIFEST_ROWS')
  if (!embeddedRows) {
    const rowsMatch = /const MANIFEST_ROWS = (\[[\s\S]*?\n\])/.exec(before)
    if (rowsMatch) {
      try {
        embeddedRows = JSON.parse(rowsMatch[1])
      } catch (_) {
        embeddedRows = null
      }
    }
  }
  if (!embeddedRows || JSON.stringify(embeddedRows) !== JSON.stringify(rows)) {
    console.error('ERRO: MANIFEST_ROWS embutido diverge do CSV canônico.')
    console.error('Regenere com: npm run embed-manifest')
    process.exit(1)
  }

  console.log(
    'embed_manifest --check: bloco embutido coincide com o CSV canônico (' +
      rows.length +
      ' registros, 13 colunas, sha ' +
      csvSha +
      ').',
  )
}

function run() {
  const mode = process.argv[2] || ''
  if (mode === '--check') {
    check()
    return
  }
  main()
}

const invokedDirectly = process.argv[1] && process.argv[1].includes('embed_manifest')
if (invokedDirectly) {
  run()
}
