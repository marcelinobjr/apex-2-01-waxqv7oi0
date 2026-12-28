/**
 * APEX-PNEUS-01 / P4 — FONTE DE DADOS DA "ENGENHARIA DE PNEUS"
 *
 * Camada SÓ DE LEITURA. Reúne, para o contexto real (carreira ativa, temporada,
 * evento, carro), o que as quatro abas precisam:
 *
 *   - circuito e condições ................ Pista e condições
 *   - inventário físico do carro .......... Jogos disponíveis
 *   - stints registrados .................. Testes e análise
 *   - planos de estratégia ................ Comparador
 *
 * Regras que a missão cobra e estão respeitadas aqui:
 *   - não fabricar Mercedes/Albert Park nem estoque de exemplo: sem carreira ou
 *     sem evento o retorno traz `null`/vazio COM MOTIVO, nunca dado inventado;
 *   - não consumir pneus, não avançar relógio e não escrever nada;
 *   - distinguir "sem dado" de "erro" de "vazio legítimo".
 */

import pb from '@/lib/pocketbase/client'
import { circuits, type Circuit } from '@/data/game'
import { careerService, type CareerRecord } from '@/services/career'
import type { SeasonRecord } from '@/services/teamManagement'
import type { PhysicalTyreSet } from '@/services/raceInteractiveModel'
import { resolveCircuitTyreProfile, type CircuitTyreProfile } from '@/services/tyrePhysicsConfig'
import { circuitHistory, circuitPhotoUrl } from '@/data/circuitCalendarData'
import { findCanonicalDriver } from '@/data/game'
import { readSurface, type SurfaceReading } from '@/services/trackSurfaceService'

/**
 * Nome exibível de um piloto. Regra do dono (25/12/2026): o código técnico
 * (`pil_0069`) NUNCA aparece — ou sai o nome completo, ou a sigla de 3 letras.
 * Se nem o registro canônico existir, é melhor não ter nome do que vazar id.
 */
export function nomeDoPiloto(driverId: string): string {
  if (!driverId) return ''
  const d = findCanonicalDriver(driverId)
  if (d?.nome) return d.nome
  if (d?.sigla) return d.sigla
  // Sem registro: derivar do id é melhor que expor o id inteiro, mas só se ele
  // não parecer um id técnico (pil_0069 / driver_0001).
  if (/^(pil_|driver_)/i.test(driverId)) return ''
  return driverId
}

export type TyrePageStatus =
  | 'carregando'
  | 'sem-carreira'
  | 'sem-evento'
  | 'sem-estoque'
  | 'sem-teste'
  | 'ok'
  | 'erro'

export interface TyrePageCockpit {
  driverId: string
  driverName: string
  carIndex: 1 | 2
}

/** Medição de um composto, vinda do Treino Livre (stint real). */
export interface TyreMeasureTest {
  compound: string
  bestLapS: number
  laps: number
  session: string
}

/**
 * O que o TREINO mediu, por carro. É a razão de existir desta página: sem isto
 * a "cobertura dos testes" era um zero fixo mesmo com TL1/TL2/TL3 concluídos
 * (defeito relatado pelo dono em 25/12/2026).
 */
export interface TyrePagePractice {
  /** Composto -> melhor volta medida, por carro. */
  medido: Record<1 | 2, Record<string, TyreMeasureTest>>
  /** Voltas válidas por carro. */
  voltas: Record<1 | 2, number>
  /** Sessões de treino que tinham stint deste carro. */
  sessoes: Record<1 | 2, string[]>
  /** Quantos stints cada carro rodou no total. */
  stints: Record<1 | 2, number>
}

export interface TyrePageContext {
  status: TyrePageStatus
  motivo?: string
  career: CareerRecord | null
  seasonYear: number | null
  eventId: string | null
  eventName: string | null
  eventRound: number | null
  circuitId: string | null
  circuit: Circuit | null
  profile: CircuitTyreProfile | null
  /** Foto panorâmica oficial (repo do 2.01) e história do circuito. */
  circuitPhoto: string | null
  circuitHistory: string
  cockpit: TyrePageCockpit[]
  carIndex: 1 | 2
  inventory: PhysicalTyreSet[]
  /** O que os Treinos Livres mediram — alimenta a cobertura e a comparação. */
  practice: TyrePagePractice
  /**
   * TRACK-01 (28/12/2026): superfície da pista do fim de semana, lida do próprio
   * evento. `null` = nenhum treino/classificação rodou ainda, e a tela diz isso
   * em vez de mostrar zeros.
   */
  surface?: import('@/services/trackSurfaceService').SurfaceReading | null
  /** Sessão em que a leitura foi feita (TL1, Q1, Corrida…). */
  surfaceSession?: string | null
}

/**
 * Lê os stints reais do Treino Livre (TL1/TL2/TL3) e devolve, por carro, o
 * melhor tempo de cada composto, as voltas válidas e as sessões com dado.
 *
 * Fonte: `weekendProgress.freePracticeData[TLx].stintsHistory.car1|car2` — o
 * MESMO registro que o FreePracticeSessionPage grava. Nada é estimado.
 */
function medirTreino(
  progress: {
    freePracticeData?: Record<string, unknown>
    freePractice?: Record<string, unknown>
  } | null,
): TyrePagePractice {
  const out: TyrePagePractice = {
    medido: { 1: {}, 2: {} },
    voltas: { 1: 0, 2: 0 },
    sessoes: { 1: [], 2: [] },
    stints: { 1: 0, 2: 0 },
  }
  if (!progress) return out
  // Onde os treinos ficam: `freePracticeData` é o canônico; alguns estados
  // antigos gravam em `freePractice`. Lemos os dois para não perder histórico.
  const fonte = progress.freePracticeData || progress.freePractice
  if (!fonte || typeof fonte !== 'object') return out

  for (const code of ['TL1', 'TL2', 'TL3']) {
    const sessao = (fonte as Record<string, unknown>)[code] as
      | { stintsHistory?: { car1?: unknown[]; car2?: unknown[] } }
      | undefined
    if (!sessao?.stintsHistory) continue
    for (const carIndex of [1, 2] as const) {
      const lista = carIndex === 1 ? sessao.stintsHistory.car1 : sessao.stintsHistory.car2
      if (!Array.isArray(lista) || lista.length === 0) continue
      out.sessoes[carIndex].push(code)
      out.stints[carIndex] += lista.length
      for (const raw of lista) {
        const stint = raw as { compound?: string; laps?: Array<{ lapTimeS?: number }> }
        const composto = String(stint?.compound || '')
        const tempos = (Array.isArray(stint?.laps) ? stint.laps : [])
          .map((l) => (typeof l?.lapTimeS === 'number' ? l.lapTimeS : 0))
          .filter((v) => Number.isFinite(v) && v > 0)
        if (!composto || tempos.length === 0) continue
        out.voltas[carIndex] += tempos.length
        const melhor = Math.min(...tempos)
        const atual = out.medido[carIndex][composto]
        if (!atual) {
          out.medido[carIndex][composto] = {
            compound: composto,
            bestLapS: melhor,
            laps: tempos.length,
            session: code,
          }
        } else {
          atual.bestLapS = Math.min(atual.bestLapS, melhor)
          atual.laps += tempos.length
        }
      }
    }
  }
  return out
}

export const EMPTY_CONTEXT: TyrePageContext = {
  status: 'carregando',
  career: null,
  seasonYear: null,
  eventId: null,
  eventName: null,
  eventRound: null,
  circuitId: null,
  circuit: null,
  profile: null,
  circuitPhoto: null,
  circuitHistory: '',
  cockpit: [],
  carIndex: 1,
  inventory: [],
  practice: {
    medido: { 1: {}, 2: {} },
    voltas: { 1: 0, 2: 0 },
    sessoes: { 1: [], 2: [] },
    stints: { 1: 0, 2: 0 },
  },
}

/**
 * Carrega o contexto. Nunca lança: erro vira `status: 'erro'` com a mensagem
 * real, para a página mostrar "tentar de novo" em vez de lista vazia.
 */
export async function loadTyrePageContext(options?: {
  eventId?: string
  carIndex?: 1 | 2
}): Promise<TyrePageContext> {
  const carIndex = options?.carIndex ?? 1

  let career: CareerRecord | null = null
  try {
    career = await careerService.getActiveCareer()
  } catch (err) {
    return {
      ...EMPTY_CONTEXT,
      status: 'erro',
      motivo: `Falha ao ler a carreira ativa: ${String(err)}`,
    }
  }
  if (!career) {
    return {
      ...EMPTY_CONTEXT,
      status: 'sem-carreira',
      motivo: 'Nenhuma carreira ativa selecionada.',
    }
  }

  try {
    // A temporada é a do ano corrente da carreira — mesma consulta usada pelo
    // teamManagementService para resolver a season ativa.
    let season: SeasonRecord | null = null
    try {
      season = await pb
        .collection('seasons')
        .getFirstListItem<SeasonRecord>(
          `career_id = "${career.id}" && year = ${career.current_year}`,
        )
    } catch {
      season = null
    }
    if (!season) {
      return {
        ...EMPTY_CONTEXT,
        career,
        seasonYear: career.current_year,
        carIndex,
        status: 'sem-evento',
        motivo: 'A temporada atual ainda não tem calendário publicado.',
      }
    }

    // Evento: o pedido, ou o próximo ainda não concluído.
    let event: {
      id: string
      circuit_id?: string
      round?: number
      track_name?: string
      status?: string
    } | null = null
    if (options?.eventId) {
      event = await pb.collection('season_events').getOne(options.eventId)
    } else {
      const open = await pb
        .collection('season_events')
        .getList(1, 1, {
          filter: `season_id = "${season.id}" && status != "COMPLETED"`,
          sort: 'round',
        })
        .catch(() => null)
      event = (open?.items?.[0] as typeof event) ?? null
    }
    if (!event) {
      return {
        ...EMPTY_CONTEXT,
        career,
        seasonYear: season.year,
        carIndex,
        status: 'sem-evento',
        motivo: 'Todos os eventos da temporada estão concluídos.',
      }
    }

    const circuitId = event.circuit_id ?? null
    const circuit = circuitId ? (circuits.find((c) => c.id === circuitId) ?? null) : null
    const profile = circuitId ? resolveCircuitTyreProfile(circuitId) : null
    const circuitPhoto = circuitId ? circuitPhotoUrl(circuitId) : null
    const historico = circuitId ? circuitHistory(circuitId) : ''

    let cockpit = await loadCockpit(career)

    // Inventário real: weekendProgress.tyreInventory[piloto] do evento.
    const ev = await pb.collection('season_events').getOne(event.id)
    const results = (ev.results || {}) as Record<string, unknown>
    const progress = (results.weekendProgress || null) as {
      tyreInventory?: Record<string, PhysicalTyreSet[]>
    } | null

    // Sem contrato ativo legível, o cockpit é derivado do inventário que o
    // próprio evento já tem — nunca de um piloto inventado.
    if (cockpit.length === 0 && progress?.tyreInventory) {
      const chaves = Object.keys(progress.tyreInventory)
      cockpit = chaves.slice(0, 2).map((driverId, i) => ({
        driverId,
        // NOME, nunca o código técnico do piloto: `pil_0069` não pode chegar à tela
        // (regra do dono, 25/12). Sem registro canônico, mostra a sigla derivada.
        driverName: nomeDoPiloto(driverId),
        carIndex: (i === 0 ? 1 : 2) as 1 | 2,
      }))
    }

    const chosen = cockpit.find((c) => c.carIndex === carIndex) ?? cockpit[0]
    const rawInv =
      chosen && progress?.tyreInventory ? progress.tyreInventory[chosen.driverId] : null
    const inventory = Array.isArray(rawInv) ? rawInv : []

    return {
      status: inventory.length > 0 ? 'ok' : 'sem-estoque',
      motivo:
        inventory.length > 0
          ? undefined
          : 'O estoque deste fim de semana ainda não foi gerado — ele nasce ao abrir o Treino Livre ou o GP.',
      career,
      seasonYear: season.year,
      eventId: event.id,
      eventName: event.track_name || circuit?.nome || 'GP',
      eventRound: typeof event.round === 'number' ? event.round : null,
      circuitId,
      circuit,
      profile,
      circuitPhoto,
      circuitHistory: historico,
      cockpit,
      carIndex,
      inventory,
      practice: medirTreino(progress as never),
    }
  } catch (err) {
    return {
      ...EMPTY_CONTEXT,
      career,
      carIndex,
      status: 'erro',
      motivo: `Falha ao carregar o contexto do fim de semana: ${String(err)}`,
    }
  }
}

async function loadCockpit(career: CareerRecord): Promise<TyrePageCockpit[]> {
  try {
    const year = career.current_year
    // Fonte canônica do cockpit: driver_contracts ACTIVE com role PRIMARY_1/2 e
    // vigência no ano corrente (mesma regra da Central da Equipe).
    const list = await pb.collection('driver_contracts').getFullList({
      filter: `career_id = "${career.id}" && contract_status = "ACTIVE" && start_season <= ${year} && end_season >= ${year}`,
      sort: 'role',
    })
    const cockpit: TyrePageCockpit[] = []
    for (const role of ['PRIMARY_1', 'PRIMARY_2'] as const) {
      const rec = list.find((r) => String(r.role) === role)
      if (!rec) continue
      const driverId = String(rec.driver_id || '')
      if (!driverId) continue
      cockpit.push({
        driverId,
        // TYRE-COCKPIT-NAME-01 (27/12/2026) — AQUI NASCIA O "Carro 1 · undefined".
        // `driver_name` NÃO existe em `driver_contracts` (o campo é `driver_id`),
        // então `String(rec.driver_name)` devolvia a STRING "undefined" — não
        // vazia, literal — e ela ia direto para o botão de troca de carro.
        // A ordem correta é: nome canônico do piloto a partir do id (que já tem
        // a regra do dono: nome completo ou sigla, nunca o código técnico) e só
        // depois o fallback para o registro do contrato, se um dia ele tiver.
        driverName:
          nomeDoPiloto(driverId) ||
          (String(rec.driver_name || '').trim() !== 'undefined'
            ? String(rec.driver_name || '').trim()
            : ''),
        carIndex: role === 'PRIMARY_1' ? 1 : 2,
      })
    }
    return cockpit
  } catch {
    return []
  }
}

/* --------------------------------------------------------------- derivados */

/** Vida restante do jogo (0..100). */
export function remainingLifePct(set: PhysicalTyreSet): number {
  if (typeof set.lifePct === 'number') return Math.max(0, Math.min(100, set.lifePct))
  return Math.max(0, 100 - (set.wearPct ?? 0))
}

/** Desgaste acumulado (0..100). */
export function wearPct(set: PhysicalTyreSet): number {
  if (typeof set.wearPct === 'number') return Math.max(0, Math.min(100, set.wearPct))
  return Math.max(0, 100 - remainingLifePct(set))
}

/** Rótulo de condição derivado do estado físico (não é leitura de sensor). */
export function conditionLabel(set: PhysicalTyreSet): string {
  const life = remainingLifePct(set)
  if (life <= 0) return 'Esgotado'
  if (life >= 95) return 'Novo'
  if (life >= 70) return 'Pouco uso'
  if (life >= 35) return 'Usado'
  return 'Muito uso'
}

/** Classe de cor da barra de vida (acompanhada SEMPRE de texto — nunca só cor). */
export function lifeTone(set: PhysicalTyreSet): 'ok' | 'warn' | 'bad' {
  const life = remainingLifePct(set)
  if (life >= 60) return 'ok'
  if (life >= 30) return 'warn'
  return 'bad'
}

/**
 * Imagem oficial do composto do repositório canônico do 2.01.
 *
 * Os binários vivem em `src/assets/pneus/` e entram pelo pipeline do Vite: o
 * `public/` não é servido pelo preview e o hotlink do raw.githubusercontent é
 * bloqueado no navegador (naturalWidth 0), então a imagem tem de ser IMPORTADA.
 * Uso a família `tyre-*.jpg` (sem acento no nome, mesmo binário dos arquivos
 * acentuados do repositório).
 */
import tyreSoftImg from '@/assets/pneus/tyre-soft.jpg'
import tyreMediumImg from '@/assets/pneus/tyre-medium.jpg'
import tyreHardImg from '@/assets/pneus/tyre-hard.jpg'
import tyreIntermediateImg from '@/assets/pneus/tyre-intermediate.jpg'
import tyreWetImg from '@/assets/pneus/tyre-wet.jpg'

export function compoundImageUrl(compound: string): string {
  switch (compound) {
    case 'SOFT':
      return tyreSoftImg
    case 'MEDIUM':
      return tyreMediumImg
    case 'HARD':
      return tyreHardImg
    case 'INTERMEDIATE':
      return tyreIntermediateImg
    case 'WET':
      return tyreWetImg
    default:
      return tyreMediumImg
  }
}
