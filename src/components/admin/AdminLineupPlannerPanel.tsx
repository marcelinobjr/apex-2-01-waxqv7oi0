// src/components/admin/AdminLineupPlannerPanel.tsx
// LINEUP-PLANNER-01 (19/11/2026)
//
// PEDIDO DO DONO: "cria uma tela pra eu escolher os pilotos para 2028 de todas as
// equipes no jogo" — inclusive as equipes que não estão no campeonato.
//
// O QUE ESTA TELA FAZ
// -------------------
// Para a temporada escolhida, mostra TODAS as equipes do jogo com as 3 vagas da regra
// do dono (2 titulares + 1 reserva). Cada vaga é um seletor com os pilotos livres.
// Grava contratos em `driver_contracts` com `start_season = end_season = ano`,
// `contract_status = 'ACTIVE'`, `source = 'ADMIN_LINEUP'`.
//
// POR QUE ISSO IMPORTA: a virada de temporada exige 2 titulares distintos + 1 reserva
// em CADA equipe do grid, inclusive as que não correm. Uma equipe incompleta bloqueia
// a transição inteira (foi o que travou 2027→2028).

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Check,
  AlertCircle,
  Users,
  Save,
  RefreshCw,
  Search,
  ChevronDown,
  ChevronRight,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import pb from '@/lib/pocketbase/client'
import { drivers, teams, findCanonicalDriver } from '@/data/game'
import { careerService, type CareerRecord } from '@/services/career'
import {
  buildLineupPlan,
  planBlockers,
  occupiedDriverIds,
  type LineupContract,
  type LineupRole,
} from '@/services/lineupPlannerService'
// CONTRACT-SLOT-EXCLUSIVE-01: vaga exclusiva — contratar demite o anterior.
import { contractSlotService } from '@/services/contractSlotService'

/** Rótulos das vagas, como o dono lê. */
const ROTULO_VAGA: Record<LineupRole, string> = {
  PRIMARY_1: 'Titular 1',
  PRIMARY_2: 'Titular 2',
  RESERVE: 'Reserva',
}

interface Edicao {
  teamId: string
  role: LineupRole
  driverId: string
}

export function AdminLineupPlannerPanel() {
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [contracts, setContracts] = useState<LineupContract[]>([])
  const [loading, setLoading] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [ano, setAno] = useState<number>(2028)
  const [busca, setBusca] = useState('')
  const [aberta, setAberta] = useState<Record<string, boolean>>({})
  const [edicoes, setEdicoes] = useState<Record<string, string>>({})

  const nomeDoPiloto = useCallback((driverId: string) => {
    const d = findCanonicalDriver(driverId)
    return d?.nome || driverId
  }, [])

  const carregar = useCallback(async () => {
    setLoading(true)
    try {
      const car = await careerService.getActiveCareer()
      setCareer(car)
      if (car) {
        const recs = await pb
          .collection('driver_contracts')
          .getFullList<LineupContract>({ filter: `career_id = "${car.id}"` })
        setContracts(recs)
        setAno(Math.max(2026, Number(car.current_year) || 2027) + 1)
      }
    } catch (err) {
      console.error('[LINEUP-PLANNER] falha ao carregar:', err)
      toast.error('Não foi possível carregar os contratos.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  // Todas as equipes do jogo, marcando quais estão no grid da carreira.
  const equipesDoPlano = useMemo(() => {
    const noGrid = new Set(
      (career?.teams_config_frozen || []).map((t: { teamId?: string }) => String(t.teamId)),
    )
    return (teams as Array<{ id: string; nome: string; codigo?: string }>).map((t) => ({
      teamId: t.id,
      teamName: t.nome,
      teamCode: t.codigo,
      inGrid: noGrid.has(t.id),
    }))
  }, [career])

  // Contratos efetivos = gravados + edições ainda não salvas.
  const contratosEfetivos = useMemo<LineupContract[]>(() => {
    const base = [...contracts]
    for (const chave of Object.keys(edicoes)) {
      const [teamId, role] = chave.split('|')
      const driverId = edicoes[chave]
      if (!driverId) continue
      // Remove o contrato atual daquela vaga e injeta o escolhido.
      for (let i = base.length - 1; i >= 0; i--) {
        const c = base[i]
        if (
          String(c.team_id) === teamId &&
          String(c.role).toUpperCase() === role &&
          Number(c.start_season) <= ano &&
          ano <= Number(c.end_season)
        ) {
          base.splice(i, 1)
        }
      }
      base.push({
        id: `novo_${teamId}_${role}`,
        team_id: teamId,
        driver_id: driverId,
        role,
        contract_status: 'ACTIVE',
        start_season: ano,
        end_season: ano,
        salary_annual: 4_000_000,
      })
    }
    return base
  }, [contracts, edicoes, ano])

  const plano = useMemo(
    () =>
      buildLineupPlan({
        teams: equipesDoPlano,
        contracts: contratosEfetivos,
        year: ano,
        driverName: nomeDoPiloto,
      }),
    [equipesDoPlano, contratosEfetivos, ano, nomeDoPiloto],
  )

  const ocupados = useMemo(() => occupiedDriverIds(plano), [plano])
  const { blockers, totalFaltando } = useMemo(() => planBlockers(plano), [plano])

  // Pilotos disponíveis: catálogo inteiro menos os já escalados.
  const pilotosDisponiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return (drivers as Array<{ id: string; nome: string; overall?: number }>)
      .filter((d) => {
        if (termo && !d.nome?.toLowerCase().includes(termo)) return false
        return true
      })
      .map((d) => ({ id: d.id, nome: d.nome, overall: d.overall }))
      .sort((a, b) => (b.overall || 0) - (a.overall || 0))
  }, [busca])

  const totalEdicoes = Object.keys(edicoes).filter((k) => edicoes[k]).length

  const escolher = (teamId: string, role: LineupRole, driverId: string) => {
    setEdicoes((prev) => ({ ...prev, [`${teamId}|${role}`]: driverId }))
  }

  const alternar = (teamId: string) => setAberta((prev) => ({ ...prev, [teamId]: !prev[teamId] }))

  const salvar = async () => {
    if (!career) return
    const pendentes = Object.keys(edicoes).filter((k) => edicoes[k])
    if (pendentes.length === 0) {
      toast.info('Nada para salvar.')
      return
    }
    setSalvando(true)
    const userId = pb.authStore.record?.id
    if (!userId) {
      toast.error('Sessão expirada. Entre novamente.')
      setSalvando(false)
      return
    }

    let criados = 0
    const falhas: string[] = []

    for (const chave of pendentes) {
      const [teamId, role] = chave.split('|')
      const driverId = edicoes[chave]
      try {
        // Encerra o contrato atual daquela vaga nesta temporada, se existir.
        const existentes = await pb.collection('driver_contracts').getFullList<LineupContract>({
          filter: `career_id = "${career.id}" && team_id = "${teamId}" && role = "${role}" && start_season <= ${ano} && end_season >= ${ano}`,
        })
        for (const ex of existentes) {
          if (String(ex.driver_id) === driverId) continue
          await pb.collection('driver_contracts').update(ex.id, {
            contract_status: 'TERMINATED',
            terminated_at: new Date().toISOString(),
            termination_reason: 'Substituído na escalação administrativa',
          })
        }
        // CONTRACT-SLOT-EXCLUSIVE-01: mesma regra do resto do jogo — a vaga é
        // exclusiva, entrar demite quem estava. Aqui não há create manual: quem
        // garante o encerramento do anterior é o serviço canônico.
        await contractSlotService.assinarParaVaga({
          careerId: career.id,
          userId,
          teamId,
          driverId,
          role: role as 'PRIMARY_1' | 'PRIMARY_2' | 'RESERVE',
          seasonYear: ano,
          endSeason: ano,
          salaryAnnual: 4_000_000,
          signingBonus: 0,
          buyoutClause: 2_000_000,
          source: 'ADMIN_LINEUP',
          motivoSubstituicao: `Substituído na escalação administrativa da vaga ${role} (${ano})`,
        })
        criados++
      } catch (err) {
        falhas.push(`${teamId}/${role}: ${err instanceof Error ? err.message : 'erro'}`)
      }
    }

    setSalvando(false)
    if (falhas.length > 0) {
      toast.error(`${criados} salvo(s), ${falhas.length} falha(s). ${falhas[0]}`)
    } else {
      toast.success(`${criados} vaga(s) salva(s) para ${ano}.`)
    }
    setEdicoes({})
    await carregar()
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground gap-2">
        <RefreshCw className="w-4 h-4 animate-spin" /> Carregando escalações...
      </div>
    )
  }

  if (!career) {
    return (
      <Card className="p-6 text-center text-muted-foreground">
        Nenhuma carreira ativa encontrada.
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      {/* Cabeçalho */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-lg flex items-center gap-2">
              <Users className="w-5 h-5 text-primary" />
              Escalação de todas as equipes
            </h3>
            <p className="text-xs text-muted-foreground mt-1">
              Regra: 2 titulares distintos + 1 reserva por equipe — inclusive as que não estão no
              campeonato.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Select value={String(ano)} onValueChange={(v) => setAno(Number(v))}>
              <SelectTrigger className="w-[120px] h-9 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[2026, 2027, 2028, 2029, 2030].map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button onClick={salvar} disabled={salvando || totalEdicoes === 0} className="gap-2">
              <Save className="w-4 h-4" />
              {salvando ? 'Salvando...' : `Salvar (${totalEdicoes})`}
            </Button>
          </div>
        </div>

        {/* Resumo de bloqueios */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {totalFaltando === 0 && blockers.length === 0 ? (
            <Badge className="bg-emerald-600 text-white gap-1">
              <Check className="w-3 h-3" /> Todas as equipes completas em {ano}
            </Badge>
          ) : (
            <Badge variant="outline" className="border-rose-500/50 text-rose-400 gap-1">
              <AlertCircle className="w-3 h-3" />
              {blockers.length} equipe(s) com pendência · {totalFaltando} vaga(s) aberta(s)
            </Badge>
          )}
          <span className="text-[11px] text-muted-foreground">
            {plano.filter((p) => p.inGrid).length} equipes no grid ·{' '}
            {plano.filter((p) => !p.inGrid).length} fora do grid
          </span>
        </div>
      </Card>

      {/* Busca de piloto */}
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Filtrar pilotos nos seletores..."
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          className="pl-9"
        />
      </div>

      {/* Lista de equipes */}
      <div className="space-y-2">
        {plano.map((t) => {
          const expandida = aberta[t.teamId] ?? (t.missing.length > 0 || t.issues.length > 0)
          const pendente = t.missing.length > 0 || t.issues.length > 0
          return (
            <Card key={t.teamId} className={pendente ? 'border-rose-500/40' : ''}>
              <button
                onClick={() => alternar(t.teamId)}
                className="w-full flex items-center justify-between gap-2 p-3 text-left hover:bg-muted/30"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {expandida ? (
                    <ChevronDown className="w-4 h-4 shrink-0" />
                  ) : (
                    <ChevronRight className="w-4 h-4 shrink-0" />
                  )}
                  <span className="font-bold text-sm truncate">{t.teamName}</span>
                  {t.inGrid ? (
                    <Badge variant="outline" className="text-[10px]">
                      grid
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-[10px] text-muted-foreground">
                      catálogo
                    </Badge>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {t.seats.map((s) => (
                    <Badge
                      key={s.role}
                      variant="outline"
                      className={`text-[10px] ${s.driverId ? 'border-emerald-500/40 text-emerald-400' : 'border-rose-500/40 text-rose-400'}`}
                    >
                      {ROTULO_VAGA[s.role].slice(0, 4)}: {s.driverName || '—'}
                    </Badge>
                  ))}
                </div>
              </button>

              {expandida && (
                <div className="px-3 pb-3 space-y-2">
                  {t.issues.map((iss, i) => (
                    <div key={i} className="text-[11px] text-rose-400 flex items-start gap-1.5">
                      <AlertCircle className="w-3 h-3 mt-0.5 shrink-0" /> {iss}
                    </div>
                  ))}

                  {t.seats.map((s) => {
                    const chave = `${t.teamId}|${s.role}`
                    const valor = edicoes[chave] ?? s.driverId ?? ''
                    const editado = Boolean(edicoes[chave])
                    return (
                      <div key={s.role} className="flex items-center gap-2">
                        <span className="text-[11px] w-16 text-muted-foreground shrink-0">
                          {ROTULO_VAGA[s.role]}
                        </span>
                        <Select
                          value={valor || 'vazio'}
                          onValueChange={(v) => escolher(t.teamId, s.role, v)}
                        >
                          <SelectTrigger
                            className={`h-8 text-xs flex-1 ${editado ? 'border-primary' : ''}`}
                          >
                            <SelectValue placeholder="escolher piloto" />
                          </SelectTrigger>
                          <SelectContent className="max-h-[280px]">
                            <SelectItem value="vazio">— vazio —</SelectItem>
                            {s.driverId && !ocupados.has(s.driverId) ? null : null}
                            {pilotosDisponiveis
                              .filter(
                                (p) => p.id === valor || !ocupados.has(p.id) || p.id === s.driverId,
                              )
                              .map((p) => (
                                <SelectItem key={p.id} value={p.id}>
                                  {p.nome} {p.overall ? `· ${p.overall}` : ''}
                                </SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                        {s.driverId && !editado && (
                          <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </Card>
          )
        })}
      </div>
    </div>
  )
}

export default AdminLineupPlannerPanel
