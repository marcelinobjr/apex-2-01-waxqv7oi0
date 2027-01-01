/**
 * NÚCLEO ESPORTIVO — ESTADO OFICIAL DA CORRIDA (DYN-04B, 01/01/2027)
 *
 * POR QUE ESTE ARQUIVO EXISTE
 * ---------------------------
 * A `/corrida-2d` desenha o que `cenaCorrida.avancar` devolve, mas nada disso é
 * publicado como um ESTADO OFICIAL que outros consumidores possam ler. Cada tela
 * que precisar de classificação, gap ou telemetria reinventa a conta — e cada
 * reinvenção diverge.
 *
 * Aqui a cena física é PROMOVIDA (decisão da DYN-04A, seção 6) e passa a
 * publicar um `SnapshotCorrida`. Este módulo LÊ a cena e monta o retrato
 * oficial. Ele NÃO simula, NÃO move carro, NÃO decide nada.
 *
 * REGRA DE OURO: um valor que não existe é `null`, nunca `0`. Zero é um número
 * legítimo (zero voltas, zero dano) e usá-lo como "não sei" produziu o "gap 0"
 * enganoso de telas anteriores.
 */

import { CARRO } from '@/services/tracado'
import type { Cena } from '@/services/cenaCorrida'

// ============================================================================
// CONTRATO
// ============================================================================

export type FaseOficial = 'APRESENTACAO' | 'GRADE' | 'LUZES' | 'CORRIDA' | 'ENCERRADA'

export type EstadoOperacional = 'CORRENDO' | 'NA_VIA_DE_BOX' | 'NO_BOX' | 'ABANDONOU'

/** Estado comportamental da trajetória (DYN-04C §14). */
export type EstadoDeTrajetoria =
  | 'NORMAL'
  | 'SEGUINDO'
  | 'ATAQUE'
  | 'DEFESA'
  | 'LADO_A_LADO'
  | 'RECUPERACAO'
  | 'BOX'
  | 'NEUTRALIZACAO'

export type Origem = 'NUCLEO' | 'DERIVADO' | 'INDISPONIVEL'

export interface PneuOficial {
  composto: string
  /** 0..100. */
  desgastePct: number
  temperaturaC: number
  /**
   * Coeficiente de aderência vigente. `null` = INDISPONÍVEL.
   * A cena não o expõe hoje; `aderenciaDoComposto` o calcula no renderizador.
   * Não usar 0: zero seria um coeficiente legítimo e falso.
   */
  mu: number | null
}
export interface DanoOficial {
  /** 0..1 (0 = inteiro). */
  asa: number
  suspensao: number
}

export interface CarroOficial {
  driverId: string
  /** Identificador da equipe. Hoje a cena não carrega: `null`. */
  equipeId: string | null
  posicao: number
  /** Metros percorridos desde a largada (voltas × comprimento + s). */
  distanciaAcumuladaM: number
  /** Posição na volta atual, 0..comprimentoM. */
  distanciaNaVoltaM: number
  /** Deslocamento lateral em metros (+ = direita; convenção única, §12). */
  lateralM: number
  x: number
  y: number
  anguloRad: number
  vMS: number
  vKmh: number
  /** Derivadas entre snapshots; `null` no primeiro. */
  aceleracaoLongitudinalMS2: number | null
  aceleracaoLateralMS2: number | null
  voltasCompletadas: number
  tempoVoltaS: number | null
  melhorVoltaS: number | null
  /** Gap para o líder por passagem na linha; `null` sem referência. */
  gapLiderS: number | null
  intervaloFrenteS: number | null
  intervaloFrenteM: number | null
  pneu: PneuOficial
  combustivel: number
  dano: DanoOficial
  estado: EstadoOperacional
  trajetoria: EstadoDeTrajetoria
  progressoM: number
}

export interface SafetyCarOficial {
  fase: string
  voltasRestantes: number
  modelo: string
  sM: number
}

export interface SnapshotCorrida {
  versao: 1
  corridaId: string
  seed: string
  /** Passo do núcleo (1/60 s cada). */
  passo: number
  /** Relógio oficial da prova, em segundos. AUTORIDADE ÚNICA. */
  tempoOficialS: number
  circuitoId: string
  voltaAtual: number
  totalVoltas: number
  fase: FaseOficial
  clima: { condicao: string; agua: number; aderencia: number }
  bandeira: 'VERDE' | 'AMARELA' | 'VERMELHA'
  neutralizacao: { ativa: boolean; tipo: 'NENHUMA' | 'SAFETY_CAR' } | null
  safetyCar: SafetyCarOficial | null
  largada: { fase: string; luzes: number; gridCompleto: boolean | null }
  carros: CarroOficial[]
  /** `true` no primeiro snapshot de uma corrida nova. */
  primeiro: boolean
}

// ============================================================================
// MEMÓRIA ENTRE SNAPSHOTS
// ============================================================================

export interface MemoriaDoNucleo {
  passo: number
  tempoOficialS: number
  anterior: SnapshotCorrida | null
  /** Instantes de simulação em que cada carro cruzou a linha. */
  cruzamentos: Record<string, number[]>
  ultimaVoltaS: Record<string, number | null>
}

export function criarMemoriaDoNucleo(): MemoriaDoNucleo {
  return {
    passo: 0,
    tempoOficialS: 0,
    anterior: null,
    cruzamentos: {},
    ultimaVoltaS: {},
  }
}

// ============================================================================
// GAP POR PASSAGEM NA LINHA (§7)
// ============================================================================

/**
 * Gap temporal por REFERÊNCIAS COMUNS DE PASSAGEM, não por velocidade universal.
 *
 * Cada carro guarda os instantes em que cruzou a linha. O gap é a diferença
 * entre a passagem do perseguidor e a do líder. É o princípio da cronometragem
 * real e não depende de velocidade média.
 *
 * RETARDATÁRIO (`voltasDoLider > voltasDoCarro`): devolve `null`. Ele está uma
 * volta atrás e misturar esse número com o gap dos carros da mesma volta seria
 * mentir na tela — quem exibe diz "+1 volta".
 *
 * SEM HISTÓRICO: `null`.
 */
export function gapPorPassagem(
  passagensDoLider: number[] | undefined,
  passagensDoCarro: number[] | undefined,
  voltasDoLider: number,
  voltasDoCarro: number,
): number | null {
  if (!passagensDoLider || passagensDoLider.length === 0) return null
  if (!passagensDoCarro || passagensDoCarro.length === 0) return null
  if (voltasDoLider - voltasDoCarro > 0) return null
  const g =
    passagensDoCarro[passagensDoCarro.length - 1] - passagensDoLider[passagensDoLider.length - 1]
  return Number.isFinite(g) ? Math.max(0, g) : null
}

// ============================================================================
// EMISSÃO
// ============================================================================

/**
 * Monta o snapshot oficial a partir da cena.
 *
 * CUSTO: percorre 22 carros e aloca um objeto por carro. NÃO clona a cena (§10).
 * Chamado uma vez por PASSO de simulação, não por quadro de tela.
 */
export function emitirSnapshot(
  cena: Cena,
  memoria: MemoriaDoNucleo,
  seed: string,
  corridaId: string,
): SnapshotCorrida {
  const total = cena.pilotos.length
  const comp = cena.pista.comprimentoM || 1
  const agua = cena.clima === 'SECO' ? 0 : 0.5
  const anterior = memoria.anterior

  const progressos = cena.pilotos.map((p) => {
    const cr = cena.cron[p.driverId]
    const est = cena.estados[p.driverId]
    return { p, cr, est, prog: cr.voltas * comp + est.s }
  })
  const ordenado = [...progressos].sort((a, b) => b.prog - a.prog)
  const posicaoDe = new Map<string, number>()
  ordenado.forEach((o, i) => posicaoDe.set(o.p.driverId, i + 1))

  const cruzamentos = memoria.cruzamentos
  const ultimaVoltaS = memoria.ultimaVoltaS
  if (anterior) {
    for (const item of progressos) {
      const antes = anterior.carros.find((c) => c.driverId === item.p.driverId)
      if (!antes) continue
      if (item.cr.voltas > antes.voltasCompletadas) {
        const lista = (cruzamentos[item.p.driverId] ??= [])
        lista.push(memoria.tempoOficialS)
        // Últimas 40 passagens bastam e o array não cresce sem fim.
        if (lista.length > 40) lista.shift()
        ultimaVoltaS[item.p.driverId] = item.cr.tVolta > 0 ? item.cr.tVolta : null
      }
    }
  }

  const lider = ordenado[0]
  const carros: CarroOficial[] = ordenado.map((item, idx) => {
    const { p, cr, est } = item
    const bx = cena.box[p.driverId]
    const dano = cena.danos[p.driverId]
    const cfg = cena.cfg[p.driverId]

    let estado: EstadoOperacional = 'CORRENDO'
    if (bx?.naVia) estado = 'NA_VIA_DE_BOX'
    else if (bx?.noBox) estado = 'NO_BOX'

    const pt = pontoDaCena(cena, p.driverId, est.s, est.off)
    const angulo = anguloDaCena(cena, est.s, est.guinada)

    let acelLong: number | null = null
    let acelLat: number | null = null
    const antes = anterior ? anterior.carros.find((c) => c.driverId === p.driverId) : undefined
    if (antes && anterior) {
      const dt = memoria.tempoOficialS - anterior.tempoOficialS
      if (dt > 0) {
        acelLong = (est.v - antes.vMS) / dt
        acelLat = (est.off - antes.lateralM) / dt / dt
      }
    }

    const gap =
      idx === 0
        ? 0
        : gapPorPassagem(
            cruzamentos[lider.p.driverId],
            cruzamentos[p.driverId],
            lider.cr.voltas,
            cr.voltas,
          )

    const daFrente = idx === 0 ? null : ordenado[idx - 1]
    let intervaloFrenteM: number | null = null
    let intervaloFrenteS: number | null = null
    if (daFrente) {
      intervaloFrenteM = Math.max(0, daFrente.prog - item.prog)
      const vRef = (est.v + daFrente.est.v) / 2
      intervaloFrenteS = vRef > 1 ? intervaloFrenteM / vRef : null
    }

    return {
      driverId: p.driverId,
      // A cena não carrega o id da equipe. `null` é honesto; '' faria o
      // consumidor achar que existe.
      equipeId: null,
      posicao: posicaoDe.get(p.driverId) ?? total,
      distanciaAcumuladaM: item.prog,
      distanciaNaVoltaM: est.s,
      lateralM: est.off,
      x: pt.x,
      y: pt.y,
      anguloRad: angulo,
      vMS: est.v,
      vKmh: est.v * 3.6,
      aceleracaoLongitudinalMS2: acelLong,
      aceleracaoLateralMS2: acelLat,
      voltasCompletadas: cr.voltas,
      tempoVoltaS: ultimaVoltaS[p.driverId] ?? null,
      melhorVoltaS: cr.melhor > 0 ? cr.melhor : null,
      gapLiderS: gap,
      intervaloFrenteS,
      intervaloFrenteM,
      pneu: {
        composto: String(cfg?.composto ?? 'DESCONHECIDO'),
        desgastePct: est.desgaste * 100,
        temperaturaC: est.temperatura,
        mu: null,
      },
      combustivel: est.combustivel,
      dano: { asa: dano?.asa ?? 0, suspensao: dano?.suspensao ?? 0 },
      estado,
      trajetoria: 'NORMAL',
      progressoM: item.prog,
    }
  })

  const sc = cena.safetyCar
  const scAtivo = sc != null && sc.fase !== 'NENHUMA' && sc.fase !== 'GREEN'

  return {
    versao: 1,
    corridaId,
    seed,
    passo: memoria.passo,
    tempoOficialS: memoria.tempoOficialS,
    circuitoId: cena.circuitoId,
    voltaAtual: lider ? lider.cr.voltas + 1 : 1,
    totalVoltas: cena.totalVoltas,
    fase: (cena.largada.fase as FaseOficial) ?? 'CORRIDA',
    clima: { condicao: String(cena.clima), agua, aderencia: 1 - agua * 0.35 },
    bandeira: scAtivo ? 'AMARELA' : 'VERDE',
    neutralizacao: scAtivo ? { ativa: true, tipo: 'SAFETY_CAR' } : null,
    safetyCar: scAtivo
      ? {
          fase: String(sc.fase),
          voltasRestantes: sc.voltasRestantes,
          modelo: String(cena.modeloSc ?? ''),
          sM: sc.s,
        }
      : null,
    largada: {
      fase: String(cena.largada.fase),
      luzes: cena.largada.luzes,
      gridCompleto: cena.grid ? cena.grid.todosPosicionados : null,
    },
    carros,
    primeiro: anterior == null,
  }
}

/** Avança o passo e publica o snapshot na memória. */
export function publicar(
  cena: Cena,
  memoria: MemoriaDoNucleo,
  seed: string,
  corridaId: string,
  dtPasso: number,
): SnapshotCorrida {
  memoria.passo += 1
  memoria.tempoOficialS += dtPasso
  const snap = emitirSnapshot(cena, memoria, seed, corridaId)
  memoria.anterior = snap
  return snap
}

// ============================================================================
// GEOMETRIA (delega à pista da cena — não recalcula)
// ============================================================================

function indiceEm(cena: Cena, s: number): number {
  const p = cena.pista
  const n = p.pts.length
  if (n === 0) return 0
  const passo = p.comprimentoM / n
  const ss = ((s % p.comprimentoM) + p.comprimentoM) % p.comprimentoM
  return Math.min(n - 1, Math.max(0, Math.floor(ss / passo)))
}

function pontoDaCena(cena: Cena, driverId: string, s: number, off: number) {
  const bx = cena.box[driverId]
  if (bx?.naVia) return { x: bx.naVia.x, y: bx.naVia.y }
  const p = cena.pista
  if (p.pts.length === 0) return { x: 0, y: 0 }
  const i = indiceEm(cena, s)
  const pt = p.pts[i]
  const q = p.normais[i] ?? [0, 1]
  return { x: pt[0] + q[0] * off, y: pt[1] + q[1] * off }
}

function anguloDaCena(cena: Cena, s: number, guinada: number): number {
  const p = cena.pista
  if (p.pts.length === 0) return 0
  const i = indiceEm(cena, s)
  const t = p.tangentes[i] ?? [1, 0]
  return Math.atan2(t[1], t[0]) + guinada
}

/**
 * NUC-T03 — a posição esportiva condiz com a física? Um carro à frente em
 * metros tem de estar à frente na classificação.
 */
export function classificacaoCoerente(snap: SnapshotCorrida): boolean {
  for (let i = 1; i < snap.carros.length; i++) {
    if (snap.carros[i].progressoM > snap.carros[i - 1].progressoM) return false
    if (snap.carros[i].posicao <= snap.carros[i - 1].posicao) return false
  }
  return true
}

export const LARGURA_CARRO_M = CARRO.larguraM
