/**
 * src/pages/QaTesteAPage.tsx
 * APEX-ROSTER-2028-01 — TESTE A: rota de QA /qa/teste-a
 *
 * Executa a suíte ADG-01..17 (isolatedAcademyDynamicGridTests) DE VERDADE no
 * navegador, em runtime, com fixtures 100% em memória — nunca lê nem modifica
 * dados da carreira real do usuário. Mostra PASS/FAIL por teste, contagens
 * reais por categoria, equipes inscritas por ID, recrutamento de novatos,
 * persistência/idempotência e parecer final APROVADO/REPROVADO calculado a
 * partir dos PASS reais. O mesmo relatório é impresso no console.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { APP_VERSION, APP_NAME } from '@/config/version'
import { teams } from '@/data/game'
import {
  selectAcademyTeams,
  buildAcademyDriverPool,
  complementPoolWithCatalogYouths,
  buildAcademyGrid,
} from '@/services/academySeriesService'
import type { AcademyCandidateTeam } from '@/services/academySeriesService'
import type { AdgTestResult } from '@/data/isolatedAcademyDynamicGridTests'
import type { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'

type SuiteModule = typeof import('@/data/isolatedAcademyDynamicGridTests')

interface MainCounts {
  catalogTotal: number
  f1Teams: number
  academyTeams: number
  f1Titulares: number
  f1Reservas: number
  academyTitulares: number
  academyReservas: number
  totalPostos: number
  academyDriverIdsUnique: number
  f1Invasion: number
  teamsWithoutReserve: number
  rookiesGenerated: number
  f1TeamIds: string[]
  academyTeamIds: string[]
}

const EXPECTED_MAIN = {
  catalogTotal: 33,
  f1Teams: 11,
  academyTeams: 22,
  f1Titulares: 22,
  f1Reservas: 11,
  academyTitulares: 44,
  academyReservas: 22,
  totalPostos: 99,
}

/**
 * Reexecuta o cenário principal (11 equipes F1) com as MESMAS funções reais
 * usadas pela suíte, sobre fixture em memória, para exibir as contagens
 * reais por categoria e a relação de equipes inscritas por ID.
 */
function computeMainScenarioCounts(): MainCounts {
  const catalogIds = teams.map((t) => t.id).sort((a, b) => a.localeCompare(b))
  const f1TeamIds = catalogIds.slice(0, 11)
  const academySel: AcademyCandidateTeam[] = selectAcademyTeams({ activeF1TeamIds: f1TeamIds })

  const teamsConfigFrozen = f1TeamIds.map((teamId, idx) => ({
    teamId,
    teamName: `Equipe F1 ${idx + 1}`,
    teamCode: `F${String(idx + 1).padStart(2, '0')}`,
    powerFactor: 100,
    driver1Id: `pil_${String(idx * 2 + 1).padStart(4, '0')}`,
    driver2Id: `pil_${String(idx * 2 + 2).padStart(4, '0')}`,
    engineId: 'ENG-0001',
  }))
  const f1ReserveIds = f1TeamIds.map((teamId, idx) => `res_f1_${teamId}_${idx}`)

  const career = {
    id: 'career_adg_page_main',
    user_id: 'user_adg_test',
    name: 'Cenário principal (fixture QA em memória)',
    initial_year: 2026,
    current_year: 2026,
    universe_type: 'DEFAULT',
    manager_archetype_id: 'engineer',
    managed_team_id: f1TeamIds[0],
    managed_team_power_factor: 100,
    master_seed: 'seed_adg_page_main',
    rules_frozen: {},
    created: '2026-01-01T00:00:00Z',
    updated: '2026-01-01T00:00:00Z',
    teams_config_frozen: teamsConfigFrozen,
  } as unknown as CareerRecord

  const ledger = {
    driver1: {
      driverId: teamsConfigFrozen[0].driver1Id,
      salaryAnnual: 10_000_000,
      durationYears: 2,
    },
    driver2: {
      driverId: teamsConfigFrozen[0].driver2Id,
      salaryAnnual: 8_000_000,
      durationYears: 2,
    },
    reserveDriver: { driverId: f1ReserveIds[0], salaryAnnual: 1_000_000, durationYears: 1 },
    engineSupplier: { engineId: 'ENG-0001', costAnnual: 15_000_000, durationYears: 2 },
  } as unknown as ContractsLedger

  const careerState = {
    id: 'state_adg_page_main',
    career_id: career.id,
    user_id: career.user_id,
    cash_balance: 15_000_000,
    cost_cap_budget: 140_000_000,
    cost_cap_spent: 40_000_000,
    team_morale: 80,
    sponsor_income_annual: 50_000_000,
    facilities_state: {},
    contracts_ledger: ledger,
    created: '2026-01-01T00:00:00Z',
    updated: '2026-01-01T00:00:00Z',
  } as unknown as CareerStateRecord

  const basePool = buildAcademyDriverPool({ career, careerState, seasonYear: 2028 })
  const fullPool = complementPoolWithCatalogYouths({
    career,
    careerState,
    seasonYear: 2028,
    pool: basePool,
    minimumNeeded: academySel.length * 3,
  })
  const grid = buildAcademyGrid({
    careerId: career.id,
    seasonYear: 2028,
    candidateTeams: academySel,
    pool: fullPool,
    previousSeason: null,
  })

  let titulares = 0
  let reservas = 0
  const driverIds = new Set<string>()
  let semReserva = 0
  for (const t of grid.teams) {
    if (t.driver1Id && t.driver2Id && t.driver1Id !== t.driver2Id) titulares += 2
    if (t.reserveDriverId && t.reserveDriverId !== t.driver1Id && t.reserveDriverId !== t.driver2Id)
      reservas += 1
    else semReserva += 1
    driverIds.add(t.driver1Id)
    driverIds.add(t.driver2Id)
    if (t.reserveDriverId) driverIds.add(t.reserveDriverId)
  }
  const f1Occupied = new Set<string>()
  for (const t of teamsConfigFrozen) {
    f1Occupied.add(t.driver1Id)
    f1Occupied.add(t.driver2Id)
  }
  for (const r of f1ReserveIds) f1Occupied.add(r)
  const f1Invasion = Array.from(driverIds).filter((d) => f1Occupied.has(d)).length

  return {
    catalogTotal: catalogIds.length,
    f1Teams: f1TeamIds.length,
    academyTeams: academySel.length,
    f1Titulares: f1TeamIds.length * 2,
    f1Reservas: f1TeamIds.length,
    academyTitulares: titulares,
    academyReservas: reservas,
    totalPostos: f1TeamIds.length * 2 + f1TeamIds.length + titulares + reservas,
    academyDriverIdsUnique: driverIds.size,
    f1Invasion: f1Invasion,
    teamsWithoutReserve: semReserva,
    rookiesGenerated: grid.generatedRookies.length,
    f1TeamIds,
    academyTeamIds: academySel.map((t) => t.teamId),
  }
}

type Phase = 'idle' | 'running' | 'done' | 'error'

interface RunState {
  phase: Phase
  results: AdgTestResult[]
  passed: number
  failed: number
  counts: MainCounts | null
  errorMessage: string
  finishedAt: string
  durationMs: number
}

const initialState: RunState = {
  phase: 'idle',
  results: [],
  passed: 0,
  failed: 0,
  counts: null,
  errorMessage: '',
  finishedAt: '',
  durationMs: 0,
}

export function QaTesteAPage() {
  const [state, setState] = useState<RunState>(initialState)
  const runningRef = useRef(false)

  const execute = useCallback(async () => {
    if (runningRef.current) return
    runningRef.current = true
    setState({ ...initialState, phase: 'running' })
    const startedAt = performance.now()
    try {
      // Import dinâmico: a execução REAL acontece aqui, no navegador.
      const mod: SuiteModule = await import('@/data/isolatedAcademyDynamicGridTests')
      const suite = await mod.runAcademyDynamicGridTests()
      const counts = computeMainScenarioCounts()
      const finishedAt = new Date().toISOString()
      const durationMs = Math.round(performance.now() - startedAt)
      const verdict = suite.failed === 0 ? 'APROVADO' : 'REPROVADO'

      // Mesmo relatório no console
      /* eslint-disable no-console */
      console.groupCollapsed(
        `%c[APEX QA] TESTE A — F1 Academy dinâmica — parecer: ${verdict} (${suite.passed}/${suite.passed + suite.failed})`,
        suite.failed === 0 ? 'color:#22c55e;font-weight:bold' : 'color:#ef4444;font-weight:bold',
      )
      console.log(`Executado em ${finishedAt} (${durationMs} ms) — fixture 100% em memória`)
      console.table(
        suite.results.map((r) => ({
          teste: r.id,
          resultado: r.ok ? 'PASS' : 'FAIL',
          descricao: r.description,
          evidencia: r.details,
        })),
      )
      console.log('Contagens reais (cenário principal, 11 F1):', counts)
      console.log('Equipes F1 (fixture):', counts.f1TeamIds.join(', '))
      console.log('Equipes Academy (por ID):', counts.academyTeamIds.join(', '))
      console.log(`PARECER FINAL: ${verdict}`)
      console.groupEnd()
      /* eslint-enable no-console */

      setState({
        phase: 'done',
        results: suite.results,
        passed: suite.passed,
        failed: suite.failed,
        counts,
        errorMessage: '',
        finishedAt,
        durationMs,
      })
    } catch (e) {
      const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e)
      /* eslint-disable no-console */
      console.groupCollapsed(
        '%c[APEX QA] TESTE A — ERRO DE EXECUÇÃO',
        'color:#ef4444;font-weight:bold',
      )
      console.error(e)
      console.groupEnd()
      /* eslint-enable no-console */
      setState({
        ...initialState,
        phase: 'error',
        errorMessage: msg,
        finishedAt: new Date().toISOString(),
      })
    } finally {
      runningRef.current = false
    }
  }, [])

  // A abertura da rota JÁ executa a suíte (execução em runtime, não inspeção).
  useEffect(() => {
    void execute()
  }, [execute])

  const verdict: 'APROVADO' | 'REPROVADO' | null =
    state.phase === 'done' ? (state.failed === 0 ? 'APROVADO' : 'REPROVADO') : null
  const c = state.counts

  return (
    <div className="min-h-screen bg-[#0b0f1a] text-slate-100 px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="space-y-1">
          <p className="text-xs uppercase tracking-widest text-slate-400">
            {APP_NAME} — QA interna
          </p>
          <h1 className="text-2xl font-bold sm:text-3xl">
            TESTE A — F1 Academy dinâmica (ADG-01..17)
          </h1>
          <p className="text-sm text-slate-400">
            Versão testada: <span className="font-mono text-slate-200">{APP_VERSION}</span> · base
            v0.0.709 (commit 96639ae) · executado em {state.finishedAt || '—'}
            {state.durationMs > 0 ? ` (${state.durationMs} ms)` : ''}
          </p>
          <p className="text-sm text-emerald-400/90">
            Execução real no navegador com fixtures 100% em memória. A carreira real do usuário
            (dz6x70tw5ce3vbr) não é lida nem modificada por esta rota.
          </p>
        </header>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void execute()}
            disabled={state.phase === 'running'}
            className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            {state.phase === 'running' ? 'Executando suíte…' : 'Executar suíte novamente'}
          </button>
          {state.phase === 'running' && (
            <span className="text-sm text-amber-300">Executando ADG-01..17 em runtime…</span>
          )}
        </div>

        {state.phase === 'error' && (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm">
            <p className="font-semibold text-red-300">Erro de execução — parecer: REPROVADO</p>
            <p className="mt-1 font-mono text-xs text-red-200">{state.errorMessage}</p>
          </div>
        )}

        {verdict && c && (
          <>
            <section
              className={`rounded-lg border p-4 ${
                verdict === 'APROVADO'
                  ? 'border-emerald-500/50 bg-emerald-500/10'
                  : 'border-red-500/50 bg-red-500/10'
              }`}
            >
              <p className="text-lg font-bold">
                PARECER FINAL:{' '}
                <span className={verdict === 'APROVADO' ? 'text-emerald-400' : 'text-red-400'}>
                  {verdict}
                </span>
              </p>
              <p className="mt-1 text-sm text-slate-300">
                {state.passed} PASS / {state.failed} FAIL em {state.results.length} testes —
                calculado a partir dos PASS reais da execução.
              </p>
            </section>

            {/* Contagens reais por categoria */}
            <section className="rounded-lg border border-slate-700/60 bg-slate-900/60 p-4">
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-300">
                Contagens reais — cenário principal (11 equipes na F1)
              </h2>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(
                  [
                    ['Equipes do catálogo', c.catalogTotal, EXPECTED_MAIN.catalogTotal],
                    ['Equipes na F1', c.f1Teams, EXPECTED_MAIN.f1Teams],
                    ['Equipes na Academy', c.academyTeams, EXPECTED_MAIN.academyTeams],
                    ['Titulares F1', c.f1Titulares, EXPECTED_MAIN.f1Titulares],
                    ['Reservas F1', c.f1Reservas, EXPECTED_MAIN.f1Reservas],
                    ['Titulares Academy', c.academyTitulares, EXPECTED_MAIN.academyTitulares],
                    ['Reservas Academy', c.academyReservas, EXPECTED_MAIN.academyReservas],
                    ['Postos escalados', c.totalPostos, EXPECTED_MAIN.totalPostos],
                  ] as Array<[string, number, number]>
                ).map(([label, real, expected]) => {
                  const ok = real === expected
                  return (
                    <div
                      key={label}
                      className={`rounded-md border p-2 ${
                        ok
                          ? 'border-emerald-600/40 bg-emerald-600/10'
                          : 'border-red-600/40 bg-red-600/10'
                      }`}
                    >
                      <p className="text-[11px] uppercase text-slate-400">{label}</p>
                      <p
                        className={`font-mono text-lg font-bold ${ok ? 'text-emerald-400' : 'text-red-400'}`}
                      >
                        {real}
                        <span className="ml-1 text-xs font-normal text-slate-400">
                          / {expected}
                        </span>
                      </p>
                    </div>
                  )
                })}
              </div>
              <p className="mt-3 text-xs text-slate-400">
                Pilotos únicos na Academy: {c.academyDriverIdsUnique} · invasão F1→Academy:{' '}
                {c.f1Invasion} · equipes sem reserva: {c.teamsWithoutReserve}
              </p>
            </section>

            {/* Recrutamento de novatos */}
            <section className="rounded-lg border border-slate-700/60 bg-slate-900/60 p-4">
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-300">
                Recrutamento de novatos
              </h2>
              <p className="text-sm text-slate-300">
                Novatos gerados no cenário principal:{' '}
                <span className="font-mono">{c.rookiesGenerated}</span> — resultado detalhado nos
                testes ADG-09 e ADG-10 abaixo.
              </p>
            </section>

            {/* Equipes inscritas por ID */}
            <section className="rounded-lg border border-slate-700/60 bg-slate-900/60 p-4">
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-300">
                Equipes inscritas por ID
              </h2>
              <p className="text-xs text-slate-400">F1 (fixture do cenário):</p>
              <p className="mb-2 break-words font-mono text-xs text-slate-200">
                {c.f1TeamIds.join(', ')}
              </p>
              <p className="text-xs text-slate-400">F1 Academy (por ID):</p>
              <p className="break-words font-mono text-xs text-slate-200">
                {c.academyTeamIds.join(', ')}
              </p>
            </section>

            {/* Tabela PASS/FAIL */}
            <section className="rounded-lg border border-slate-700/60 bg-slate-900/60 p-4">
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-300">
                Resultado por teste (execução real)
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-700 text-xs uppercase text-slate-400">
                      <th className="py-2 pr-3">Teste</th>
                      <th className="py-2 pr-3">Resultado</th>
                      <th className="py-2 pr-3">Descrição</th>
                      <th className="py-2">Evidência</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.results.map((r) => (
                      <tr
                        key={r.id}
                        className={`border-b border-slate-800/60 align-top ${
                          r.id.startsWith('ADG-14') ||
                          r.id.startsWith('ADG-15') ||
                          r.id.startsWith('ADG-16') ||
                          r.id.startsWith('ADG-17')
                            ? 'bg-amber-500/5'
                            : ''
                        }`}
                      >
                        <td className="py-2 pr-3 font-mono text-xs">{r.id}</td>
                        <td className="py-2 pr-3">
                          <span
                            className={`rounded px-2 py-0.5 text-xs font-bold ${
                              r.ok
                                ? 'bg-emerald-600/20 text-emerald-400'
                                : 'bg-red-600/20 text-red-400'
                            }`}
                          >
                            {r.ok ? 'PASS' : 'FAIL'}
                          </span>
                        </td>
                        <td className="py-2 pr-3 text-xs text-slate-200">{r.description}</td>
                        <td className="py-2 font-mono text-xs text-slate-400">{r.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-amber-300/80">
                Linhas destacadas: persistência/idempotência e transição temporal (ADG-14..17 —
                recarregar mantém elencos; reprocesso não duplica; 2027 preservado).
              </p>
            </section>
          </>
        )}
      </div>
    </div>
  )
}

export default QaTesteAPage
