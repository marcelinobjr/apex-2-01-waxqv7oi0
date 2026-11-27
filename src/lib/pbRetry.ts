// src/lib/pbRetry.ts
// RATE-LIMIT-RESILIENCE-01 (13/11/2026)
//
// PROBLEMA MEDIDO
// ---------------
// O bootstrap de carreira cria os componentes do carro em laço sequencial
// (`car_components.create` uma vez por peça, por equipe, por carro). Numa carreira
// nova isso passa de 180 requisições em poucos segundos e o PocketBase responde
// **429 Too Many Requests**. Cada 429 derrubava uma peça silenciosamente: o laço
// seguia, a carreira era criada, e o jogador ficava com o carro pela metade.
//
// Medição real (13/11/2026, carreira criada do zero pela interface):
//   carreira nova -> 100 peças em 10 equipes (8 por equipe)
//   carreira sadia -> 188 peças em 11 equipes (16 por equipe)
// Ou seja: faltou uma equipe inteira e metade das peças de cada carro.
//
// O QUE ESTE MÓDULO FAZ
// ---------------------
// Repete a operação quando a falha é TRANSITÓRIA (429 e 5xx), com espera
// exponencial e jitter. Falha real (400 de validação, 403, 404) sobe na hora —
// não adianta insistir num dado inválido, e esconder isso atrasaria o diagnóstico.

/** Erro do PocketBase com status HTTP acessível. */
export function statusDoErro(err: unknown): number {
  if (!err || typeof err !== 'object') return 0
  const e = err as { status?: number; response?: { code?: number }; code?: number }
  // O SDK do PocketBase usa ClientResponseError com `.status`;
  // respostas cruas de fetch trazem `.code`. Cobrimos os dois formatos.
  return Number(e.status) || Number(e.response?.code) || Number(e.code) || 0
}

/** Falha que vale a pena repetir: limite de requisições ou instabilidade do servidor. */
export function ehFalhaTransitoria(err: unknown): boolean {
  const s = statusDoErro(err)
  return s === 429 || s === 502 || s === 503 || s === 504 || s === 0
}

const espera = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export interface RetryOptions {
  /** Quantas tentativas no total (a primeira + as repetições). Padrão 5. */
  tentativas?: number
  /** Espera base em ms, dobrada a cada tentativa. Padrão 250. */
  baseMs?: number
  /** Teto da espera de uma tentativa. Padrão 8000. */
  maxMs?: number
  /** Rótulo para o log de diagnóstico (ex.: "car_components"). */
  rotulo?: string
}

/**
 * Executa `fn` repetindo quando a falha é transitória.
 * Devolve o resultado da primeira tentativa bem-sucedida.
 * Lança o último erro quando esgota as tentativas — nunca engole a falha.
 */
export async function comRetry<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const tentativas = Math.max(1, opts.tentativas ?? 5)
  const baseMs = Math.max(1, opts.baseMs ?? 250)
  const maxMs = Math.max(baseMs, opts.maxMs ?? 8000)

  let ultimoErro: unknown

  for (let i = 0; i < tentativas; i++) {
    try {
      return await fn()
    } catch (err) {
      ultimoErro = err

      // Falha permanente: não insiste, sobe agora.
      if (!ehFalhaTransitoria(err)) throw err

      // Esgotou: sobe o erro para quem chamou decidir (nunca silencia).
      if (i === tentativas - 1) break

      const teto = Math.min(maxMs, baseMs * Math.pow(2, i))
      // Jitter de 50%..100% do teto evita que N chamadas simultâneas
      // sincronizem e batam no limite todas juntas de novo.
      const atraso = Math.round(teto * (0.5 + Math.random() * 0.5))
      await espera(atraso)
    }
  }

  throw ultimoErro
}

/**
 * Executa `fn` com prazo máximo. Se estourar, rejeita com mensagem clara.
 *
 * SIM-WEEKEND-DEADLOCK-01 (14/11/2026)
 * ------------------------------------
 * A simulação de fim de semana roda NO NAVEGADOR (não há endpoint no servidor). Quando
 * ela não termina, a promessa nunca resolve, o `finally` do chamador não roda, a tela
 * fica em "Simulando..." para sempre — sem erro e sem saída, porque o modal nesse estado
 * ignora o fechamento. O sintoma é a tela parada, não um erro.
 *
 * Este helper garante que a espera acabe: ou o resultado chega, ou sobe um erro que a UI
 * consegue mostrar, liberando o jogador.
 */
export async function comTimeout<T>(
  fn: () => Promise<T>,
  ms: number,
  mensagem: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined

  const prazo = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(mensagem)), ms)
  })

  try {
    return await Promise.race([fn(), prazo])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * Cria um registro com retry. Açúcar para o caso mais comum — o laço do bootstrap.
 */
export function criarComRetry<T>(
  colecao: { create: (dados: Record<string, unknown>) => Promise<T> },
  dados: Record<string, unknown>,
  rotulo?: string,
): Promise<T> {
  return comRetry(() => colecao.create(dados), { rotulo })
}

/**
 * Executa uma sequência de criações respeitando um intervalo mínimo entre elas.
 *
 * Usado no bootstrap da carreira: em vez de disparar 180 requisições de uma vez,
 * espaça o suficiente para não bater no limite. Se ainda assim bater, o `comRetry`
 * de cada item segura a barra.
 */
export async function criarEmSerie<T>(
  itens: Array<Record<string, unknown>>,
  criar: (dados: Record<string, unknown>) => Promise<T>,
  opts: { intervaloMs?: number; rotulo?: string } = {},
): Promise<{ criados: T[]; falhas: Array<{ item: Record<string, unknown>; erro: unknown }> }> {
  const intervalo = Math.max(0, opts.intervaloMs ?? 0)
  const criados: T[] = []
  const falhas: Array<{ item: Record<string, unknown>; erro: unknown }> = []

  for (const item of itens) {
    try {
      criados.push(await comRetry(() => criar(item), { rotulo: opts.rotulo }))
    } catch (erro) {
      falhas.push({ item, erro })
    }
    if (intervalo > 0) await espera(intervalo)
  }

  return { criados, falhas }
}
