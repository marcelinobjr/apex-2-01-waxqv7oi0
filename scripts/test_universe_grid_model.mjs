import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

// Run the actual pure module. Prefer the project's compiler; Node 22.18+ can
// alternatively strip types directly. No dependency is installed by this test.
let ts
try {
  ts = createRequire(import.meta.url)('typescript')
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error
}
const modelUrl = new URL('../src/features/universo-apex/universeGridModel.ts', import.meta.url)
const model = ts
  ? await import(
      'data:text/javascript;base64,' +
        Buffer.from(
          ts.transpileModule(readFileSync(modelUrl, 'utf8'), {
            compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
          }).outputText,
        ).toString('base64')
    )
  : await import(modelUrl.href)
const { buildUniverseGrid, filterUniverseRows } = model

const attrs = Object.fromEntries(
  [
    'qualifyingPace',
    'racePace',
    'consistency',
    'starts',
    'overtaking',
    'defending',
    'wetWeather',
    'tyreManagement',
    'adaptability',
    'technicalFeedback',
    'pressureControl',
    'teamwork',
    'potentialMax',
    'developmentRate',
  ].map((key) => [key, 70]),
)
const makeDriver = (id, n) => ({
  id,
  displayIndex: n,
  nome: `Piloto ${n}`,
  primeiroNome: 'Piloto',
  sobrenome: String(n),
  sigla: `P${String(n).padStart(2, '0')}`,
  pais: 'Brasil',
  codigoPais: 'BR',
  equipe: '',
  overall: 70,
  ritmo: 70,
  consistencia: 70,
  ultrapassagem: 70,
  imagem: '',
  atributos: { ...attrs, personality: 'equilibrado' },
})
const catalog = {
  teams: Array.from({ length: 33 }, (_, i) => ({
    id: `team_${i + 1}`,
    nome: `Equipe ${i + 1}`,
    codigo: `T${i + 1}`,
    pais: 'Brasil',
    codigoPais: 'BR',
    corPrimaria: '#00ffff',
    corSecundaria: '#000000',
    imagem: '',
    emblema: '',
    facilities: {},
    carBaseline: {},
    engineId: 'unused_catalog_engine',
  })),
  drivers: Array.from({ length: 66 }, (_, i) =>
    makeDriver(`pil_${String(i + 1).padStart(4, '0')}`, i + 1),
  ),
  engines: Array.from({ length: 5 }, (_, i) => ({
    id: `ENG-${i + 1}`,
    nome: `Motor ${i + 1}`,
    pais: 'Brasil',
    codigoPais: 'BR',
    potencia: 80,
    confiabilidade: 80,
    eficiencia: 80,
    potencial: 80,
    custo: 'Médio',
    imagem: '',
  })),
}
function fixture() {
  const career = {
    id: 'career_a',
    user_id: 'owner_a',
    name: 'A',
    current_year: 2026,
    initial_year: 2026,
    managed_team_id: 'team_1',
    master_seed: 'seed_a',
    teams_config_frozen: catalog.teams.slice(0, 11).map((t, i) => ({
      teamId: t.id,
      teamName: t.nome,
      teamCode: t.codigo,
      driver1Id: catalog.drivers[i * 2].id,
      driver2Id: catalog.drivers[i * 2 + 1].id,
      engineId: catalog.engines[i % 5].id,
      powerFactor: 100,
    })),
  }
  const state = {
    id: 'state_a',
    career_id: career.id,
    user_id: career.user_id,
    contracts_ledger: {
      driver1: { driverId: 'pil_0001' },
      driver2: { driverId: 'pil_0002' },
      engineSupplier: { engineId: 'ENG-5' },
    },
  }
  return { career, state, contracts: [] }
}
function contract(fields = {}) {
  return {
    id: 'contract_1',
    career_id: 'career_a',
    user_id: 'owner_a',
    driver_id: 'pil_0001',
    team_id: 'team_1',
    role: 'PRIMARY_1',
    start_season: 2026,
    end_season: 2026,
    salary_annual: 1,
    contract_status: 'ACTIVE',
    source: 'INITIAL_SETUP',
    created: '',
    updated: '',
    ...fields,
  }
}
const project = (data) => buildUniverseGrid(data, catalog)

// Expectations concern business facts (membership, contracts, ownership and absence), not private helpers.
test('33 catalog teams do not enlarge the 11-team/22-driver career; suppliers are distinct and managed engine is real', () => {
  const result = project(fixture())
  assert.deepEqual(result.summary, {
    teamCount: 11,
    driverCount: 22,
    supplierCount: 5,
    isPartial: false,
    gridUnavailable: false,
  })
  assert.equal(result.rows[0].engineId, 'ENG-5')
  assert.deepEqual(
    result.rows.map((row) => row.id),
    catalog.teams.slice(0, 11).map((t) => t.id),
  )
})
test('empty career and missing grid are different states', () => {
  assert.equal(project({ career: null, state: null, contracts: [] }).summary.gridUnavailable, false)
  const data = fixture()
  data.career.teams_config_frozen = []
  assert.equal(project(data).summary.gridUnavailable, true)
  assert.equal(project(data).rows.length, 0)
})
test('repeated frozen IDs are deduplicated in inscription order and marked partial', () => {
  const data = fixture()
  data.career.teams_config_frozen.splice(1, 0, data.career.teams_config_frozen[0])
  const result = project(data)
  assert.equal(result.rows.length, 11)
  assert.equal(result.summary.isPartial, true)
  assert.equal(result.rows[1].id, 'team_2')
})
test('active replacement overrides stale ledger and frozen pairs', () => {
  const data = fixture()
  data.contracts = [contract({ driver_id: 'pil_0060' })]
  const row = project(data).rows[0]
  assert.equal(row.seats[0].driverId, 'pil_0060')
  assert.equal(row.lineupOverride.driver1Contract.id, 'contract_1')
})
test('terminated and expired drivers are not resurrected from snapshots', () => {
  for (const status of ['TERMINATED', 'EXPIRED']) {
    const data = fixture()
    data.contracts = [contract({ contract_status: status })]
    assert.equal(project(data).rows[0].seats[0].status, 'vacant')
  }
  const data = fixture()
  data.contracts = [contract({ start_season: 2025, end_season: 2025 })]
  assert.equal(project(data).rows[0].seats[0].status, 'vacant')
})
test('transferred driver belongs to only the destination cockpit', () => {
  const data = fixture()
  data.contracts = [contract({ team_id: 'team_2', role: 'PRIMARY_1' })]
  const result = project(data)
  assert.equal(result.rows[0].seats[0].status, 'vacant')
  assert.equal(result.rows[1].seats[0].driverId, 'pil_0001')
  assert.equal(result.rows.flatMap((r) => r.drivers).filter((d) => d.id === 'pil_0001').length, 1)
})
test('future and rejected negotiations do not replace current snapshots', () => {
  const data = fixture()
  data.contracts = [
    contract({
      driver_id: 'pil_0060',
      contract_status: 'FUTURE',
      start_season: 2027,
      end_season: 2027,
    }),
    contract({ id: 'rejected', driver_id: 'pil_0059', contract_status: 'REJECTED' }),
  ]
  assert.equal(project(data).rows[0].seats[0].driverId, 'pil_0001')
})
test('duplicate active persons and conflicting active seats remain unconfirmed', () => {
  const data = fixture()
  data.contracts = [contract(), contract({ id: 'duplicate', team_id: 'team_2' })]
  const result = project(data)
  assert.equal(result.rows[0].seats[0].status, 'conflict')
  assert.equal(result.rows[1].seats[0].status, 'conflict')
  const second = fixture()
  second.contracts = [contract(), contract({ id: 'other', driver_id: 'pil_0060' })]
  assert.equal(project(second).rows[0].seats[0].status, 'conflict')
})
test('explicit empty, unknown ID and absent assignment have separate labels', () => {
  const data = fixture()
  data.state.contracts_ledger.driver1.driverId = ''
  data.state.contracts_ledger.driver2.driverId = 'missing_driver'
  let row = project(data).rows[0]
  assert.equal(row.seats[0].label, 'Vaga disponível')
  assert.equal(row.seats[1].label, 'Piloto não identificado')
  delete data.state.contracts_ledger.driver1.driverId
  row = project(data).rows[0]
  assert.equal(row.seats[0].label, 'Escalação indisponível')
  data.state.contracts_ledger.driver1 = null
  assert.equal(project(data).rows[0].seats[0].label, 'Vaga disponível')
})
test('generated identities come only from complete snapshots of the owned career', () => {
  const data = fixture()
  const generated = { ...makeDriver('gen_seed_a_2026_0', 100), careerSeed: 'seed_a' }
  data.state.contracts_ledger.generatedRookies = [generated]
  data.state.contracts_ledger.driver1.driverId = generated.id
  assert.equal(project(data).rows[0].seats[0].driver, generated)
  for (const careerSeed of ['seed_a_feeder_F2', 'seed_a_feeder_F3', 'career_a']) {
    data.state.contracts_ledger.generatedRookies = [{ ...generated, careerSeed }]
    assert.equal(project(data).rows[0].seats[0].driverId, generated.id)
  }
  const other = fixture()
  other.state.contracts_ledger.driver1.driverId = generated.id
  assert.equal(
    buildUniverseGrid(other, { ...catalog, drivers: [...catalog.drivers, generated] }).rows[0]
      .seats[0].status,
    'unresolved',
  )
  other.state.contracts_ledger.generatedRookies = [{ ...generated, careerSeed: 'seed_b' }]
  assert.equal(project(other).rows[0].seats[0].status, 'unresolved')
  other.state.contracts_ledger.generatedRookies = [
    { id: generated.id, nome: 'Incomplete', careerSeed: 'seed_a' },
  ]
  assert.equal(project(other).rows[0].seats[0].status, 'unresolved')
})
test('foreign contracts cannot change the owned grid and are disclosed as partial', () => {
  const data = fixture()
  data.contracts = [contract({ career_id: 'career_b', driver_id: 'pil_0060' })]
  let result = project(data)
  assert.equal(result.rows[0].seats[0].driverId, 'pil_0001')
  assert.equal(result.summary.isPartial, true)
  data.contracts = [contract({ user_id: 'owner_b', driver_id: 'pil_0060' })]
  result = project(data)
  assert.equal(result.rows[0].seats[0].driverId, 'pil_0001')
})
test('missing state preserves legitimate frozen membership and explicitly marks partial', () => {
  const data = fixture()
  data.state = null
  const result = project(data)
  assert.equal(result.rows.length, 11)
  assert.equal(result.rows[0].engineId, 'ENG-1')
  assert.equal(result.summary.isPartial, true)
})
test('unknown engine stays absent rather than returning static catalog engine', () => {
  const data = fixture()
  data.state.contracts_ledger.engineSupplier.engineId = 'UNKNOWN'
  const row = project(data).rows[0]
  assert.equal(row.engineId, null)
  assert.equal(row.engineSupplier, 'Motor não informado')
  assert.equal(row.isPartial, true)
})
test('search finds driver code, name, country, engine and late pages before pagination', () => {
  const result = project(fixture())
  assert.equal(filterUniverseRows(result.rows, 'p22')[0].id, 'team_11')
  assert.equal(filterUniverseRows(result.rows, 'Piloto 22')[0].id, 'team_11')
  assert.equal(filterUniverseRows(result.rows, 'brásil').length, 11)
  assert.ok(filterUniverseRows(result.rows, 'motor 5').some((row) => row.id === 'team_1'))
})
test('projection and duplicate resolution never mutate career input or catalogue', () => {
  const data = fixture()
  data.career.teams_config_frozen[1].driver1Id = 'pil_0001'
  const before = JSON.stringify(data)
  const catalogBefore = JSON.stringify(catalog)
  const result = project(data)
  assert.equal(result.rows[0].seats[0].status, 'conflict')
  assert.equal(JSON.stringify(data), before)
  assert.equal(JSON.stringify(catalog), catalogBefore)
})
