import { useEffect, useMemo, useState } from 'react'
import { careerService, type CareerRecord, type CareerStateRecord } from '@/services/career'
import { driverMarketService, type DriverContractRecord } from '@/services/driverMarketService'
import { resolveTeamLineup } from '@/services/lineupResolver'
import { drivers, engines, teams } from '@/data/game'

/**
 * Carregador somente-leitura dos dados da carreira ativa para o Universo APEX.
 * Lê carreira ativa, estado da carreira e contratos; não altera nada.
 */

export interface UniverseCareerData {
  career: CareerRecord | null
  state: CareerStateRecord | null
  contracts: DriverContractRecord[]
}

export interface UniverseTeamRow {
  id: string
  nome: string
  codigo: string
  pais: string
  codigoPais: string
  corPrimaria: string
  corSecundaria: string
  isParticipating: boolean
  lineupState: string
  lineupDescription: string
  drivers: { id: string; nome: string; overall: number; pais: string; imagem: string }[]
  engineSupplier: string
}

export type UniverseLoadStatus = 'loading' | 'ready' | 'error'

export function useUniverseData(): {
  status: UniverseLoadStatus
  data: UniverseCareerData | null
  rows: UniverseTeamRow[]
  error: string | null
} {
  const [status, setStatus] = useState<UniverseLoadStatus>('loading')
  const [data, setData] = useState<UniverseCareerData | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let isMounted = true
    async function load() {
      try {
        const career = await careerService.getActiveCareer()
        if (!career) {
          if (isMounted) {
            setData({ career: null, state: null, contracts: [] })
            setStatus('ready')
          }
          return
        }
        const [contracts, state] = await Promise.all([
          driverMarketService.listContracts(career.id).catch(() => [] as DriverContractRecord[]),
          careerService.getCareerState(career.id).catch(() => null),
        ])
        if (!isMounted) return
        setData({ career, state, contracts: contracts || [] })
        setStatus('ready')
      } catch (err) {
        console.warn('[UniversoAPEX] Falha ao carregar dados da carreira ativa:', err)
        if (!isMounted) return
        setData({ career: null, state: null, contracts: [] })
        setStatus('error')
        setError('Não foi possível carregar os dados da carreira ativa.')
      }
    }
    load()
    return () => {
      isMounted = false
    }
  }, [])

  const rows = useMemo<UniverseTeamRow[]>(() => {
    const { career, state, contracts } = data ?? { career: null, state: null, contracts: [] }
    return teams.map((t) => {
      const lineup = resolveTeamLineup(t.id, career, contracts, state)
      const driversOfTeam = [lineup.driver1, lineup.driver2]
        .filter((d): d is NonNullable<typeof d> => Boolean(d))
        .map((d) => ({
          id: d.id,
          nome: d.nome,
          overall: Number(d.overall ?? 0),
          pais: d.codigoPais,
          imagem: d.imagem,
        }))
      return {
        id: t.id,
        nome: t.nome,
        codigo: t.codigo,
        pais: t.pais,
        codigoPais: t.codigoPais,
        corPrimaria: t.corPrimaria,
        corSecundaria: t.corSecundaria,
        isParticipating: lineup.isParticipatingInCareer,
        lineupState: lineup.lineupState,
        lineupDescription: lineup.lineupDescription,
        drivers: driversOfTeam,
        engineSupplier: t.engineId
          ? (engines.find((e) => e.id === t.engineId)?.nome ?? 'Fornecedor externo')
          : 'Fornecedor externo',
      }
    })
  }, [data])

  // Fallback de catálogo: com carreira ativa mas sem lineup resolvível (pilotos
  // gen_* fora do catálogo canônico), mostra a dupla estática da equipe.
  const enriched = useMemo<UniverseTeamRow[]>(() => {
    return rows.map((row) => {
      if (row.drivers.length > 0 || !data?.career) return row
      const staticPair = drivers.filter((d) => d.equipe === row.nome).slice(0, 2)
      if (staticPair.length === 0) return row
      return {
        ...row,
        drivers: staticPair.map((d) => ({
          id: d.id,
          nome: d.nome,
          overall: Number(d.overall ?? 0),
          pais: d.codigoPais,
          imagem: d.imagem,
        })),
      }
    })
  }, [rows, data])

  return { status, data, rows: enriched, error }
}
