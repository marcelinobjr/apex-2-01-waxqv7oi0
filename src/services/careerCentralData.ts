/**
 * APEX_21 / R02-R04 — Dados de GESTÃO da Central de Carreira.
 *
 * Regra desta camada: só LEITURA das coleções canônicas. Nada aqui cria
 * lançamento, move dinheiro, instala peça, renova contrato ou aplica efeito.
 * Cada informação aponta para o módulo dono da lógica.
 *
 * Nada é sintetizado: consulta que falha volta como "indisponível" com motivo,
 * nunca como zero, saldo positivo ou "tudo certo".
 */
import pb from '@/lib/pocketbase/client'
import type { CareerStateRecord, CareerRecord } from '@/services/career'
import type { SeasonRecord } from '@/services/teamManagement'
import type { AgendaItem } from '@/services/careerCentralService'
import { getCircuitById, findCanonicalDriver } from '@/data/game'
import { circuitPhotoUrl } from '@/data/circuitCalendarData'

export interface PendingDecision {
  id: string
  title: string
  detail: string
  kind: 'obrigatoria' | 'opcional' | 'informativa'
  owner: string
  route: string
  deadline?: string
}

export interface ManagementSummary {
  position: number | null
  points: number | null
  cash: number | null
  capUsed: number | null
  capBudget: number | null
  rdActive: number | null
  rdReady: number | null
  carsAtRisk: number | null
  drivers: Array<{ id: string; name: string; role: string; endSeason: number | null }>
  decisions: PendingDecision[]
  unavailable: string[]
}

export interface NextGpInfo {
  round: number | null
  name: string
  country: string
  circuitId: string
  photo: string | null
  format: string
  laps: number | null
  km: number | null
  date: string
  status: 'ok' | 'indisponivel'
  motivo: string
}

/**
 * Nome do piloto para EXIBIÇÃO.
 *
 * O contrato e o ledger guardam o CÓDIGO do piloto ("pil_0069"). Esse código é
 * referência técnica e nunca deve aparecer para o jogador. O nome de gente vem
 * do catálogo canônico do jogo (findCanonicalDriver) — a mesma fonte que Minha
 * Equipe, o Grid e o catálogo de Pilotos usam.
 *
 * Se o catálogo não conhecer o código, devolve o próprio código (nunca inventa
 * um nome) e a tela segue mostrando algo identificável.
 */
function nomeDoPiloto(codigo: string): string {
  const bruto = String(codigo || '').trim()
  if (!bruto) return 'Piloto'
  const canonico = findCanonicalDriver(bruto)
  const nome = canonico?.nome
  if (nome && nome !== '—') return nome
  return bruto
}

const managedTeamOf = (career: CareerRecord | null) => {
  if (!career) return null
  const frozen = career.teams_config_frozen || []
  return frozen.find((t) => t.teamId === career.managed_team_id) ?? null
}

/** Resumo da temporada corrente: posição e pontos do time gerenciado. */
async function readStanding(
  career: CareerRecord,
  season: SeasonRecord | null,
): Promise<{ position: number | null; points: number | null; unavailable: string | null }> {
  if (!season) return { position: null, points: null, unavailable: 'Temporada ainda não iniciada.' }
  const teamId = career.managed_team_id
  const standings = season.constructors_standings || []
  const index = standings.findIndex((c) => c.teamId === teamId)
  if (index === -1) {
    return {
      position: null,
      points: null,
      unavailable: 'Sua equipe não aparece no Mundial de Construtores desta temporada.',
    }
  }
  // A posição NÃO vem gravada no registro: é a ordem da classificação
  // canônica. Ordenamos por pontos e vitórias sem recalcular nada.
  const ordered = standings
    .slice()
    .sort((a, b) => (b.points || 0) - (a.points || 0) || (b.wins || 0) - (a.wins || 0))
  const pos = ordered.findIndex((c) => c.teamId === teamId) + 1
  return {
    position: pos > 0 ? pos : null,
    points: standings[index].points ?? null,
    unavailable: null,
  }
}

/** Finanças: lê o estado canônico. Não recalcula nem reconcilia aqui. */
function readFinances(state: CareerStateRecord | null): {
  cash: number | null
  capUsed: number | null
  capBudget: number | null
} {
  if (!state) return { cash: null, capUsed: null, capBudget: null }
  return {
    cash: typeof state.cash_balance === 'number' ? state.cash_balance : null,
    capUsed: typeof state.cost_cap_spent === 'number' ? state.cost_cap_spent : null,
    capBudget: typeof state.cost_cap_budget === 'number' ? state.cost_cap_budget : null,
  }
}

/** P&D: conta projetos em andamento e prontos para instalar. */
async function readRd(careerId: string): Promise<{
  active: number | null
  ready: number | null
  unavailable: string | null
  readyProjects: Array<{ id: string; name: string; component: string }>
}> {
  try {
    const records = await pb.collection('rd_projects').getFullList({
      filter: `career_id = "${careerId}"`,
      fields: 'id,name,status,status_canonical,component_name,rounds_remaining',
    })
    let active = 0
    let ready = 0
    const readyProjects: Array<{ id: string; name: string; component: string }> = []
    for (const r of records as Array<Record<string, unknown>>) {
      const status = String(r.status_canonical || r.status || '').toUpperCase()
      if (status === 'IN_PROGRESS' || status === 'ACTIVE' || status === 'RUNNING') active += 1
      if (status === 'COMPLETED' || status === 'READY' || status === 'AWAITING_INSTALL') {
        ready += 1
        readyProjects.push({
          id: String(r.id),
          name: String(r.name || 'Projeto de P&D'),
          component: String(r.component_name || ''),
        })
      }
    }
    return { active, ready, unavailable: null, readyProjects }
  } catch (e) {
    return {
      active: null,
      ready: null,
      unavailable: 'P&D indisponível: ' + (e instanceof Error ? e.message : String(e)),
      readyProjects: [],
    }
  }
}

/** Componentes: conta peças abaixo do limite seguro de desgaste.
 * ESCOPO-ALERTA-01: só peças da equipe gerenciada pela carreira — sem o
 * filtro por team_id, o "Peças em risco" somava componentes do grid inteiro. */
async function readComponents(
  careerId: string,
  teamId: string,
): Promise<{
  atRisk: number | null
  unavailable: string | null
}> {
  try {
    const records = await pb.collection('car_components').getFullList({
      filter: `career_id = "${careerId}" && team_id = "${teamId}"`,
      fields: 'id,component_name,condition_pct,is_installed',
    })
    let atRisk = 0
    for (const r of records as Array<Record<string, unknown>>) {
      const cond = typeof r.condition_pct === 'number' ? r.condition_pct : null
      if (cond !== null && cond < 40) atRisk += 1
    }
    return { atRisk, unavailable: null }
  } catch (e) {
    return {
      atRisk: null,
      unavailable: 'Componentes indisponíveis: ' + (e instanceof Error ? e.message : String(e)),
    }
  }
}

/** Contratos: pilotos da equipe e contratos que vencem nesta temporada. */
async function readContracts(
  career: CareerRecord,
  seasonYear: number,
): Promise<{
  drivers: Array<{ id: string; name: string; role: string; endSeason: number | null }>
  expiring: Array<{ id: string; name: string; endSeason: number }>
  unavailable: string | null
}> {
  try {
    const records = await pb.collection('driver_contracts').getFullList({
      filter: `career_id = "${career.id}" && team_id = "${career.managed_team_id}" && contract_status = "ACTIVE"`,
      fields: 'id,driver_id,role,end_season',
    })
    const drivers: Array<{ id: string; name: string; role: string; endSeason: number | null }> = []
    const expiring: Array<{ id: string; name: string; endSeason: number }> = []

    for (const r of records as Array<Record<string, unknown>>) {
      const driverRef = String(r.driver_id || '')
      const endSeason = typeof r.end_season === 'number' ? r.end_season : null
      // O contrato guarda o CÓDIGO do piloto (pil_0069), não o id do registro.
      // O nome vem do CATÁLOGO CANÔNICO do jogo (findCanonicalDriver), a mesma
      // fonte que Minha Equipe e o Grid usam. A coleção `drivers` do backend
      // pode estar vazia em carreiras de fixture — consultá-la devolvia o
      // código "pil_0069" na tela, que é referência técnica, não nome de gente.
      const name = nomeDoPiloto(driverRef)
      const role = String(r.role || '')
      drivers.push({ id: driverRef, name, role, endSeason })
      if (endSeason !== null && endSeason <= seasonYear) {
        expiring.push({ id: String(r.id), name, endSeason })
      }
    }
    return { drivers, expiring, unavailable: null }
  } catch (e) {
    return {
      drivers: [],
      expiring: [],
      unavailable: 'Contratos indisponíveis: ' + (e instanceof Error ? e.message : String(e)),
    }
  }
}

/** Resumo completo. Cada falha vira motivo explícito, não número zero. */
export async function loadManagementSummary(
  career: CareerRecord,
  state: CareerStateRecord | null,
  season: SeasonRecord | null,
): Promise<ManagementSummary> {
  const unavailable: string[] = []

  const standing = await readStanding(career, season)
  if (standing.unavailable) unavailable.push(standing.unavailable)

  const fin = readFinances(state)
  if (!state) unavailable.push('Finanças indisponíveis: estado da carreira não carregado.')

  const rd = await readRd(career.id)
  if (rd.unavailable) unavailable.push(rd.unavailable)

  const comp = await readComponents(career.id, career.managed_team_id)
  if (comp.unavailable) unavailable.push(comp.unavailable)

  const seasonYear = season?.year ?? career.current_year
  const contracts = await readContracts(career, seasonYear)
  if (contracts.unavailable) unavailable.push(contracts.unavailable)

  // Decisões: só o que é comprovadamente aplicável e acionável.
  const decisions: PendingDecision[] = []

  for (const c of contracts.expiring) {
    decisions.push({
      id: `contract-${c.id}`,
      title: `Contrato de ${c.name} vence em ${c.endSeason}`,
      detail: 'Renove ou negocie antes do fim da temporada para não perder o piloto.',
      kind: 'opcional',
      owner: 'Contratos e mercado',
      route: '/equipe/pilotos',
    })
  }

  for (const p of rd.readyProjects) {
    decisions.push({
      id: `rd-${p.id}`,
      title: `P&D pronto para instalar: ${p.name}`,
      detail: p.component
        ? `Componente ${p.component} aguardando instalação no carro.`
        : 'Projeto concluído aguardando instalação.',
      kind: 'opcional',
      owner: 'Projetos / P&D',
      route: '/equipe/projetos',
    })
  }

  return {
    position: standing.position,
    points: standing.points,
    cash: fin.cash,
    capUsed: fin.capUsed,
    capBudget: fin.capBudget,
    rdActive: rd.active,
    rdReady: rd.ready,
    carsAtRisk: comp.atRisk,
    drivers: contracts.drivers,
    decisions,
    unavailable,
  }
}

/** Próximo GP: usa catálogo real do jogo + foto oficial do circuito. */
export function buildNextGp(
  round: number | null,
  circuitId: string,
  format: string,
  date: string,
): NextGpInfo {
  const base: NextGpInfo = {
    round,
    name: '',
    country: '',
    circuitId,
    photo: circuitId ? circuitPhotoUrl(circuitId) : null,
    format,
    laps: null,
    km: null,
    date,
    status: 'indisponivel',
    motivo: '',
  }

  if (!circuitId) {
    return { ...base, motivo: 'A rodada não informa circuito. Nada a exibir.' }
  }

  const circuit = getCircuitById(circuitId)
  if (!circuit) {
    return {
      ...base,
      motivo: `O circuito ${circuitId} não está no catálogo desta versão do jogo.`,
    }
  }

  return {
    ...base,
    name: circuit.nome,
    country: circuit.pais,
    laps: circuit.voltas,
    km: circuit.extensaoKm,
    status: 'ok',
    motivo: '',
  }
}

/**
 * Título do compromisso DE GESTÃO para exibição.
 *
 * O backend não conhece o catálogo de nomes (ele vive no frontend), então o
 * item de contrato chega com o CÓDIGO do piloto no `refId`. Aqui o código vira
 * nome de gente. Os demais itens já chegam com o título pronto.
 */
export function tituloDoItem(item: AgendaItem): string {
  if (item.kind === 'CONTRATO') {
    const quem = item.refId ? nomeDoPiloto(item.refId) : ''
    return quem ? `Contrato de ${quem} termina` : 'Contrato termina'
  }
  return item.title
}

/** Rótulo do time gerenciado, com o nome congelado da carreira. */
export function managedTeamLabel(career: CareerRecord | null): string {
  const team = managedTeamOf(career)
  return team?.teamName || 'Equipe'
}

/** Código do time gerenciado (para o cartão do cabeçalho). */
export function managedTeamCode(career: CareerRecord | null): string {
  const team = managedTeamOf(career)
  return team?.teamCode || ''
}
