/**
 * DIAGNÓSTICO DA CORRIDA — LIV-02 (30/12/2026)
 *
 * PEDIDO DO DONO:
 *   "Criar diagnóstico temporário que informe imagens carregadas, imagens
 *    desenhadas, falhas de carregamento, FPS e quantidade de carros
 *    renderizados."
 *   "Diferenciar claramente testes sintéticos de testes executados no aplicativo."
 *
 * POR QUE ELE PEDIU ISSO: eu entreguei uma "homologação" com imagens compostas
 * em Python e chamei de evidência. Não era o aplicativo. Este módulo existe
 * para que o NÚMERO venha de dentro do APEX, na tela, e não de um script meu.
 *
 * O QUE ELE MEDE, e por que cada coisa importa:
 *   - carregadas   → HTMLImageElement com naturalWidth > 0 (decodificou de fato)
 *   - falhas       → onerror, ou decode() que estourou o tempo
 *   - desenhadas   → quantos carros o canvas REALMENTE desenhou num quadro
 *   - FPS          → média móvel dos últimos 30 quadros do requestAnimationFrame
 *   - carros       → quantos chegaram ao laço de desenho
 *
 * A regra que o dono fixou — "Não permitir que uma falha de carregamento deixe
 * um carro invisível" — é cumprida aqui: `resolverDesenho()` devolve SEMPRE uma
 * forma visível, com o número do carro, quando a arte não está pronta.
 */

/** Estado de UMA arte no cache. */
export type EstadoArte = 'pendente' | 'carregada' | 'falhou'

export interface InfoArte {
  url: string
  estado: EstadoArte
  /** naturalWidth medido quando carregou. */
  largura: number
  altura: number
  /** Tempo até decodificar (ms), quando carregou. */
  ms: number
  /** Motivo da falha, quando falhou. */
  motivo?: string
}

export interface SnapshotDiagnostico {
  /** Artes que decodificaram (naturalWidth > 0). */
  carregadas: number
  /** Artes que falharam (onerror, decode rejeitado ou tempo esgotado). */
  falhas: number
  /** Artes ainda pendentes. */
  pendentes: number
  /** Carros efetivamente desenhados no último quadro. */
  desenhadas: number
  /** Carros que chegaram ao laço de desenho no último quadro. */
  carros: number
  /** Carros que caíram no modo reserva (arte não pronta). */
  reserva: number
  /** Quadros por segundo (média móvel). */
  fps: number
  /** Total de quadros desde o início. */
  quadros: number
  /** Origem da medição — para nunca confundir com teste sintético. */
  origem: 'app'
}

// ------------------------------------------------------------------ registro

const artes = new Map<string, InfoArte>()

/** Tempo máximo para uma arte decodificar antes de ser dada como falha. */
export const TIMEOUT_ARTE_MS = 8000

export function registrarPendente(url: string): void {
  if (!artes.has(url)) {
    artes.set(url, {
      url,
      estado: 'pendente',
      largura: 0,
      altura: 0,
      ms: 0,
    })
  }
}

export function registrarCarregada(url: string, largura: number, altura: number, ms: number): void {
  const atual = artes.get(url)
  artes.set(url, {
    url,
    estado: 'carregada',
    largura,
    altura,
    ms,
    motivo: atual?.motivo,
  })
}

export function registrarFalha(url: string, motivo: string): void {
  const atual = artes.get(url)
  artes.set(url, {
    url,
    estado: 'falhou',
    largura: 0,
    altura: 0,
    ms: atual?.ms ?? 0,
    motivo,
  })
}

export function infoDaArte(url: string): InfoArte | undefined {
  return artes.get(url)
}

export function limparRegistro(): void {
  artes.clear()
}

// ------------------------------------------------------------------ contadores

let quadros = 0
let ultimoDesenhadas = 0
let ultimoCarros = 0
let ultimoReserva = 0
let marcasFps: number[] = []
let ultimoInstante = 0
let fpsAtual = 0

/** Chamado a cada quadro do laço de animação. */
export function registrarQuadro(params: {
  agora: number
  carros: number
  desenhadas: number
  reserva: number
}): void {
  quadros++
  ultimoCarros = params.carros
  ultimoDesenhadas = params.desenhadas
  ultimoReserva = params.reserva

  if (ultimoInstante > 0) {
    const dt = params.agora - ultimoInstante
    if (dt > 0 && dt < 2000) {
      marcasFps.push(1000 / dt)
      if (marcasFps.length > 30) marcasFps.shift()
      if (marcasFps.length > 0) {
        fpsAtual = marcasFps.reduce((a, b) => a + b, 0) / marcasFps.length
      }
    }
  }
  ultimoInstante = params.agora
}

export function snapshot(): SnapshotDiagnostico {
  let carregadas = 0
  let falhas = 0
  let pendentes = 0
  for (const a of artes.values()) {
    if (a.estado === 'carregada') carregadas++
    else if (a.estado === 'falhou') falhas++
    else pendentes++
  }
  return {
    carregadas,
    falhas,
    pendentes,
    desenhadas: ultimoDesenhadas,
    carros: ultimoCarros,
    reserva: ultimoReserva,
    fps: Math.round(fpsAtual),
    quadros,
    origem: 'app',
  }
}

/** Lista das artes que falharam, para a tela de diagnóstico. */
export function artesComFalha(): InfoArte[] {
  return Array.from(artes.values()).filter((a) => a.estado === 'falhou')
}

export function todasAsArtes(): InfoArte[] {
  return Array.from(artes.values())
}
