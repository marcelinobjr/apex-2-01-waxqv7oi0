/**
 * PIT LANE — trajetória PRÓPRIA, fora da pista
 *
 * O que existia antes era a pista inteira deslocada: o carro continuava
 * avançando no `s` do traçado e só o `off` mudava. Não havia entrada, baia nem
 * saída. Este módulo cria uma POLILINHA PRÓPRIA:
 *
 *     ENTRADA (spline) → VIA RETA (14 m fora) → SAÍDA (spline)
 *
 * O carro percorre esta polilinha por COMPRIMENTO DE ARCO PRÓPRIO — distância e
 * velocidade na via são medidas na via, não na pista.
 *
 * SOBRE AS BAIAS (decidido pelo dono em 29/12): "1 - só da minha equipe". Cada
 * equipe TEM o seu arco fixo na via (é o que a física usa para parar o carro no
 * lugar certo), mas só a baia da SUA equipe é desenhada.
 */

export interface PontoDaVia {
  x: number
  y: number
  angulo: number
  /** Distância percorrida na via até este ponto (m). */
  arcoM: number
}

export interface Baia {
  equipe: number
  arcoM: number
  x: number
  y: number
  angulo: number
}

export interface PitLane {
  pontos: PontoDaVia[]
  comprimentoM: number
  /** Todas as 23 vagas (11 a 33). */
  baias: Baia[]
  /** Qual dessas é a SUA — só ela é desenhada. */
  baiaDaMinhaEquipe: Baia | null
  arcoInicioReta: number
  arcoFimReta: number
  sEntrada: number
  sSaida: number
}

const ENTRADA_M = 90
const SAIDA_M = 90
/** Afastamento lateral da via em relação ao eixo da pista (m). */
export const DISTANCIA_VIA_M = 14

/**
 * DYN-04C.3 §2.D — LIMITE DE VELOCIDADE DA VIA POR CIRCUITO.
 *
 * O §2.D proíbe "aplicar obrigatoriamente 80 km/h a todos os circuitos quando
 * houver configuração diferente". Estes valores são do regulamento de cada
 * traçado, não de um número único. Circuito sem entrada explícita usa o padrão.
 */
export const LIMITE_VIA_POR_CIRCUITO: Record<string, number> = {
  'CIR-0008': 60, // Circuit de Monaco — via curta, limite baixo
  'CIR-0016': 80, // Monza
  'CIR-0021': 80, // Interlagos
}
export const LIMITE_VIA_PADRAO_KMH = 80

export function limiteDaVia(circuitoId: string): number {
  return LIMITE_VIA_POR_CIRCUITO[circuitoId] ?? LIMITE_VIA_PADRAO_KMH
}

/** Equipes com vaga fixa: 11 a 33 (23 vagas). */
export const EQUIPES_COM_BAIA = Array.from({ length: 23 }, (_, i) => i + 11)

function suave(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  return x * x * (3 - 2 * x)
}

export function montarPitLane(params: {
  sEntrada: number
  comprimentoViaM: number
  comprimentoPistaM: number
  passoM?: number
  lado?: 1 | -1
  /** Número da equipe do jogador (11 a 33), para marcar a baia dela. */
  minhaEquipe?: number
  amostra: (metros: number) => { x: number; y: number; nx: number; ny: number }
}): PitLane {
  const passo = params.passoM ?? 2
  const lado = params.lado ?? 1
  const L = params.comprimentoPistaM
  const viaM = Math.max(ENTRADA_M + SAIDA_M + 60, params.comprimentoViaM)
  const total = ENTRADA_M + viaM + SAIDA_M

  const pontos: PontoDaVia[] = []
  let arco = 0
  let anterior: { x: number; y: number } | null = null

  for (let m = 0; m <= total; m += passo) {
    // ======================================================================
    // DYN-04C.3 §2.E — A VIA NÃO PODE COMEÇAR DENTRO DO CORREDOR DA PISTA.
    //
    // DEFEITO MEDIDO: com `DISTANCIA_VIA_M * suave(m/ENTRADA_M)` — smoothstep
    // puro — a separação entre a via e o centro da pista era de apenas
    // **2,00 m nos primeiros 10 m** e só passava de 6 m depois de 40 m:
    //
    //   arco=0  → separação 2,00 m   (o carro tem 1,87 m de largura)
    //   arco=10 → 2,05 m
    //   arco=40 → 6,17 m
    //
    // Resultado: um carro na pista a `off=0,22` e outro entrando na via se
    // interpenetravam 1,87 m. A rampa é suave de propósito (é como um carro
    // entra), mas partia de ZERO deslocamento, e o corredor da pista e a boca
    // da via ocupavam o mesmo espaço no início.
    //
    // CORREÇÃO: a rampa parte do deslocamento em que a via já está fora do
    // corredor ocupado (largura do carro + folga), não de zero. O TRAÇADO da
    // pista não muda — muda só onde a via começa a existir em relação a ela.
    // ======================================================================
    const OFF_SAIDA_DO_CORREDOR = 2.6 // > largura do carro (1,87) + folga
    let off: number
    if (m < ENTRADA_M) {
      off = OFF_SAIDA_DO_CORREDOR + (DISTANCIA_VIA_M - OFF_SAIDA_DO_CORREDOR) * suave(m / ENTRADA_M)
    } else if (m < ENTRADA_M + viaM) {
      off = DISTANCIA_VIA_M
    } else {
      off =
        OFF_SAIDA_DO_CORREDOR +
        (DISTANCIA_VIA_M - OFF_SAIDA_DO_CORREDOR) * (1 - suave((m - ENTRADA_M - viaM) / SAIDA_M))
    }
    const sPista = params.sEntrada + m
    const a = params.amostra(((sPista % L) + L) % L)
    const x = a.x + a.nx * off * lado
    const y = a.y + a.ny * off * lado

    if (anterior) arco += Math.hypot(x - anterior.x, y - anterior.y)
    const angulo = anterior ? Math.atan2(y - anterior.y, x - anterior.x) : 0
    pontos.push({ x, y, angulo, arcoM: arco })
    anterior = { x, y }
  }

  // As 23 vagas: equipes 11 a 33, na parte reta, com margem nas pontas.
  const arcoInicioReta = ENTRADA_M + 20
  const arcoFimReta = ENTRADA_M + viaM - 20
  const quantas = EQUIPES_COM_BAIA.length
  const baias: Baia[] = EQUIPES_COM_BAIA.map((equipe, i) => {
    const t = quantas <= 1 ? 0.5 : i / (quantas - 1)
    const alvo = arcoInicioReta + (arcoFimReta - arcoInicioReta) * t
    let p = pontos[0]
    for (const c of pontos) {
      if (c.arcoM >= alvo) {
        p = c
        break
      }
      p = c
    }
    return { equipe, arcoM: alvo, x: p.x, y: p.y, angulo: p.angulo }
  })

  const minha = baias.find((b) => b.equipe === params.minhaEquipe) ?? null

  return {
    pontos,
    comprimentoM: total,
    baias,
    baiaDaMinhaEquipe: minha,
    arcoInicioReta: ENTRADA_M,
    arcoFimReta: ENTRADA_M + viaM,
    sEntrada: params.sEntrada,
    sSaida: (params.sEntrada + total) % L,
  }
}

/** Ponto da via no arco pedido (interpolado). */
export function pontoNoArco(via: PitLane, arcoM: number): { x: number; y: number; angulo: number } {
  const a = Math.max(0, Math.min(via.comprimentoM, arcoM))
  let ant = via.pontos[0]
  for (const p of via.pontos) {
    if (p.arcoM >= a) {
      const seg = p.arcoM - ant.arcoM || 1
      const t = (a - ant.arcoM) / seg
      return {
        x: ant.x + (p.x - ant.x) * t,
        y: ant.y + (p.y - ant.y) * t,
        angulo: p.angulo,
      }
    }
    ant = p
  }
  return { x: ant.x, y: ant.y, angulo: ant.angulo }
}

/** A vaga fixa da equipe, se ela estiver na faixa 11..33. */
export function baiaDaEquipe(via: PitLane, equipe: number): Baia | null {
  return via.baias.find((b) => b.equipe === equipe) ?? null
}
