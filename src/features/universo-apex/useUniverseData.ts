import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { careerService, type CareerRecord, type CareerStateRecord } from '@/services/career'
import type { DriverContractRecord } from '@/services/driverMarketService'
import { drivers, engines, teams } from '@/data/game'
import {
  buildUniverseGrid,
  type UniverseCareerData,
  type UniverseSummary,
  type UniverseTeamRow,
} from './universeGridModel'

export type {
  UniverseCareerData,
  UniverseSeat,
  UniverseSeatStatus,
  UniverseSummary,
  UniverseTeamRow,
} from './universeGridModel'
export { filterUniverseRows, normalizeUniverseSearch } from './universeGridModel'

export type UniverseLoadStatus = 'loading' | 'ready' | 'error'

async function readQuery<T>(query: Promise<T>, message: string): Promise<T> {
  try {
    return await query
  } catch {
    throw new Error(message)
  }
}

/**
 * Read-only GETs, scoped to the authenticated owner. Do not replace these with
 * getCareerState (initializes F2/F3) or listContracts (turns request errors into []).
 * Neither loading the grid nor opening its sheets writes to the career or registry.
 */
export function useUniverseData(): {
  status: UniverseLoadStatus
  data: UniverseCareerData | null
  rows: UniverseTeamRow[]
  summary: UniverseSummary
  error: string | null
  reload: () => void
  contextKey: string
} {
  const [status, setStatus] = useState<UniverseLoadStatus>('loading')
  const [data, setData] = useState<UniverseCareerData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const preferenceAtLoad = useRef<string | null>(null)
  const requestGeneration = useRef(0)

  const reload = useCallback(() => {
    // Clear immediately: an open A-team/driver sheet must not survive a B context.
    requestGeneration.current += 1
    setData(null)
    setError(null)
    setStatus('loading')
    setRevision((value) => value + 1)
  }, [])

  useEffect(() => {
    let mounted = true
    const generation = requestGeneration.current
    const isCurrent = () => mounted && requestGeneration.current === generation
    const controller = new AbortController()
    setData(null)
    setError(null)
    setStatus('loading')

    async function load() {
      try {
        const userId = pb.authStore.record?.id
        if (!userId)
          throw new Error(
            'Sua sessão não está disponível. Entre novamente para consultar a carreira.',
          )
        const storageKey = careerService.getActiveCareerStorageKey(userId)
        let savedId: string | null
        try {
          savedId = localStorage.getItem(storageKey)
        } catch {
          throw new Error('Não foi possível consultar a seleção da carreira ativa.')
        }
        preferenceAtLoad.current = savedId
        const careerList = await readQuery(
          pb.collection('careers').getFullList<CareerRecord>({
            filter: pb.filter('user_id = {:userId}', { userId }),
            sort: '-updated',
            requestKey: null,
            signal: controller.signal,
          }),
          'Não foi possível carregar suas carreiras. Tente novamente.',
        )
        if (careerList.some((entry) => entry.user_id !== userId)) {
          throw new Error('Os dados recebidos não pertencem ao usuário da sessão.')
        }
        if (pb.authStore.record?.id !== userId)
          throw new Error('A sessão mudou durante a leitura. Atualize os dados.')
        // Same selection order as the application, without writing the preference.
        const career = savedId ? careerList.find((entry) => entry.id === savedId) : careerList[0]
        if (savedId && !career)
          throw new Error('A carreira selecionada não está disponível para esta sessão.')
        if (localStorage.getItem(storageKey) !== savedId) {
          if (isCurrent()) reload()
          return
        }
        if (!career) {
          if (isCurrent()) {
            setData({ career: null, state: null, contracts: [] })
            setStatus('ready')
          }
          return
        }
        const filter = pb.filter('career_id = {:careerId} && user_id = {:userId}', {
          careerId: career.id,
          userId,
        })
        const [statePage, contracts] = await Promise.all([
          readQuery(
            pb.collection('career_state').getList<CareerStateRecord>(1, 2, {
              filter,
              requestKey: null,
              signal: controller.signal,
            }),
            'Não foi possível carregar o estado da carreira. A escalação não foi presumida.',
          ),
          readQuery(
            pb.collection('driver_contracts').getFullList<DriverContractRecord>({
              filter,
              sort: '-start_season,driver_id',
              requestKey: null,
              signal: controller.signal,
            }),
            'Não foi possível carregar os contratos da carreira. A escalação não foi presumida.',
          ),
        ])
        if (statePage.totalItems > 1 || statePage.items.length > 1) {
          throw new Error(
            'Há mais de um estado para esta carreira. Não é possível confirmar a escalação.',
          )
        }
        const state = statePage.items[0] ?? null
        if (
          (state && (state.career_id !== career.id || state.user_id !== userId)) ||
          contracts.some((entry) => entry.career_id !== career.id || entry.user_id !== userId)
        ) {
          throw new Error('Os dados recebidos não correspondem à carreira ativa.')
        }
        if (pb.authStore.record?.id !== userId)
          throw new Error('A sessão mudou durante a leitura. Atualize os dados.')
        if (localStorage.getItem(storageKey) !== savedId) {
          if (isCurrent()) reload()
          return
        }
        if (!isCurrent()) return
        setData({ career, state, contracts })
        setStatus('ready')
      } catch (err) {
        if (!isCurrent()) return
        setData(null)
        setError(
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar os dados da carreira ativa.',
        )
        setStatus('error')
      }
    }
    void load()
    return () => {
      mounted = false
      controller.abort()
    }
  }, [revision, reload])

  useEffect(() => {
    const unsubscribe = pb.authStore.onChange(() => reload())
    const refreshIfChanged = () => {
      try {
        const key = careerService.getActiveCareerStorageKey()
        if (localStorage.getItem(key) !== preferenceAtLoad.current) reload()
      } catch {
        /* A retry from the visible error state will report storage failure. */
      }
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === careerService.getActiveCareerStorageKey())
        refreshIfChanged()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshIfChanged()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('focus', refreshIfChanged)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      unsubscribe()
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('focus', refreshIfChanged)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [reload])

  const grid = useMemo(() => buildUniverseGrid(data, { teams, drivers, engines }), [data])
  const contextKey = `${pb.authStore.record?.id ?? 'anonymous'}:${revision}:${status}:${data?.career?.id ?? ''}:${data?.career?.current_year ?? ''}`
  return { status, data, rows: grid.rows, summary: grid.summary, error, reload, contextKey }
}
