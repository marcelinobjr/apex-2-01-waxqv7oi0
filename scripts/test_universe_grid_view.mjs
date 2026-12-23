import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

let ts
try {
  ts = createRequire(import.meta.url)('typescript')
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error
}
async function loadPureModule(relative) {
  const url = new URL(relative, import.meta.url)
  return ts
    ? import(
        'data:text/javascript;base64,' +
          Buffer.from(
            ts.transpileModule(readFileSync(url, 'utf8'), {
              compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
            }).outputText,
          ).toString('base64')
      )
    : import(url.href)
}
const { paginateUniverseRows, universeContextLabel } = await loadPureModule(
  '../src/features/universo-apex/universeGridView.ts',
)
const { filterUniverseRows } = await loadPureModule(
  '../src/features/universo-apex/universeGridModel.ts',
)

const rows = Array.from({ length: 11 }, (_, i) => ({
  id: `team_${i + 1}`,
  nome: `Equipe ${i + 1}`,
  codigo: `T${i + 1}`,
  pais: 'Brasil',
  codigoPais: 'BR',
  engineSupplier: i === 10 ? 'Honda' : 'Mercedes',
  seats: [
    {
      status: 'confirmed',
      nome: i === 10 ? 'José Silva' : `Piloto ${i + 1}`,
      sigla: i === 10 ? 'SIL' : `P${i + 1}`,
    },
  ],
}))

test('eleven entries form 6 + 5 without adding catalogue fillers', () => {
  const first = paginateUniverseRows(rows, 1)
  const last = paginateUniverseRows(rows, 2)
  assert.equal(first.rows.length, 6)
  assert.equal(last.rows.length, 5)
  assert.deepEqual([first.first, first.last, first.total], [1, 6, 11])
  assert.deepEqual([last.first, last.last, last.total], [7, 11, 11])
  assert.equal(new Set([...first.rows, ...last.rows].map((r) => r.id)).size, 11)
})
test('a search on the whole grid finds a driver originally on page two and clamps the old page', () => {
  const filtered = filterUniverseRows(rows, '  JOSE  ')
  const result = paginateUniverseRows(filtered, 2)
  assert.equal(result.page, 1)
  assert.equal(result.totalPages, 1)
  assert.deepEqual(
    result.rows.map((r) => r.id),
    ['team_11'],
  )
  // "sil" also matches BraSIL: verify inclusion without inventing a ranking rule.
  assert.ok(filterUniverseRows(rows, 'sil').some((row) => row.id === 'team_11'))
  assert.equal(filterUniverseRows(rows, 'HONDA')[0].id, 'team_11')
})
test('empty results and invalid page inputs produce bounded indices', () => {
  assert.deepEqual(paginateUniverseRows([], 4), {
    page: 1,
    totalPages: 1,
    total: 0,
    first: 0,
    last: 0,
    rows: [],
  })
  for (const page of [-3, 0, NaN, Infinity]) assert.equal(paginateUniverseRows(rows, page).page, 1)
  assert.equal(paginateUniverseRows(rows, 999).page, 2)
  assert.equal(paginateUniverseRows(rows, 1.9).page, 1)
})
test('context comes from career year/universe, never the 2026 illustration', () => {
  assert.equal(
    universeContextLabel({ universe_type: 'f1_oficial', current_year: 2029, initial_year: 2026 }),
    'F1 Oficial · Temporada 2029',
  )
  assert.equal(
    universeContextLabel({ universe_type: 'livre', current_year: 2032 }),
    'Universo Livre · Temporada 2032',
  )
  assert.equal(
    universeContextLabel({ universe_type: 'grid_expandido', current_year: 2028 }),
    'Grid Expandido · Temporada 2028',
  )
  assert.equal(
    universeContextLabel({ universe_type: 'unknown', current_year: 0, initial_year: 2027 }),
    'Universo da carreira · Temporada 2027',
  )
  assert.equal(
    universeContextLabel({ universe_type: 'unknown', current_year: null }),
    'Universo da carreira · Temporada não informada',
  )
})
