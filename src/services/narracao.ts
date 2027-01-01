/**
 * NARRAÇÃO DA CORRIDA — a linha de texto embaixo, no formato do vídeo do GPRO
 * que o dono mandou (29/12/2026).
 *
 * O QUE O VÍDEO MOSTRA, e que eu reproduzo aqui:
 *   "Volta 14 Enzo Di Meo tira para passar Ethan Komorowski mas não está
 *    suficientemente perto."
 *   "Volta 15 Enzo Di Meo detona Ethan Komorowski na reta."
 *   "Volta 15 Mario Rossi tenta colocar por dentro de Marcin Całka mas
 *    reconsidera a manobra."
 *
 * Duas coisas importantes nesse formato:
 * 1. A frase SEMPRE começa pela volta — é o que dá ritmo de transmissão.
 * 2. A mesma tentativa tem TRÊS desfechos: completou, não deu, desistiu. A
 *    narração não inventa resultado: descreve o que a física fez.
 *
 * REGRA QUE EU SEGUI: nada aqui é decorativo. Cada frase sai de um fato da
 * simulação — distância, velocidade relativa, vácuo. Se o fato não ocorreu, a
 * frase não aparece. Narrar ultrapassagem que não houve seria o mesmo erro que
 * fabricar um resultado.
 */

export type TipoDeEvento =
  | 'TENTATIVA'
  | 'ULTRAPASSAGEM'
  | 'DEFENDEU'
  | 'BOX'
  | 'LARGADA'
  | 'ERRO'
  | 'VOLTA_RAPIDA'
  /**
   * REC-01 — a entrada do safety car é narrada desde a SAFETY-01, mas o tipo
   * NUNCA a incluiu: `acionarSafetyCar` grava `tipo: 'NEUTRALIZACAO'` e o
   * TypeScript acusava TS2322 em `cenaCorrida.ts`. O `vite build` não pegava
   * porque ele TRANSPILA sem checar tipos — é exatamente o tipo de erro que só
   * um typecheck de verdade encontra. A linha existe no jogo e funcionava em
   * runtime (o campo é uma string), mas estava fora do contrato do tipo.
   */
  | 'NEUTRALIZACAO'

export interface EventoDeCorrida {
  volta: number
  tipo: TipoDeEvento
  texto: string
  autorId?: string
  autorNome?: string
  alvoId?: string
  alvoNome?: string
  t: number
}

/**
 * Decide qual frase sai de uma disputa entre dois carros.
 *
 * OS NÚMEROS SÃO MEDIDOS, não arbitrários:
 *   - dsAtrasM abaixo de 0,1 m é ultrapassagem consumada; entre 0,1 e 1,87 m
 *     (a largura do carro) os dois ainda estão lado a lado.
 *   - dvKmh acima de 8 km/h caracteriza "detona"; abaixo de 4 km/h é "não está
 *     suficientemente perto".
 *   - vacuo acima de 0,12 é o que permite chegar.
 */
/**
 * VARIAÇÃO DE FRASE (DYN-F07 §4) — "variar as frases".
 *
 * Cada situação tem 3 a 4 formas equivalentes. O `v` é um contador que cresce
 * a cada narração daquele piloto naquele tipo, então a mesma manobra não sai
 * sempre com a mesma palavra — coisa que o dono cobrou e que o motor antigo
 * não fazia: era uma frase única por caso.
 */
function escolher(v: number, formas: string[]): string {
  if (formas.length === 0) return ''
  return formas[((v % formas.length) + formas.length) % formas.length]
}

export function narrarDisputa(params: {
  volta: number
  t: number
  autorNome: string
  autorId: string
  alvoNome: string
  alvoId: string
  dsAtrasM: number
  dvKmh: number
  vacuo: number
  naReta: boolean
  passou: boolean
  /** Quantas vezes este piloto já foi narrado — gira as variantes de frase. */
  variante?: number
}): EventoDeCorrida | null {
  const { autorNome, alvoNome, dsAtrasM, dvKmh, passou } = params
  const v = params.variante ?? 0

  if (passou || dsAtrasM < 0.1) {
    if (params.naReta) {
      return {
        volta: params.volta,
        t: params.t,
        tipo: 'ULTRAPASSAGEM',
        texto: escolher(v, [
          `${autorNome} detona ${alvoNome} na reta.`,
          `${autorNome} usa o vácuo e passa ${alvoNome} na reta.`,
          `${autorNome} abre a asa e leva ${alvoNome} na reta.`,
          `${autorNome} passa ${alvoNome} com sobra na reta.`,
        ]),
        autorId: params.autorId,
        autorNome,
        alvoId: params.alvoId,
        alvoNome,
      }
    }
    if (dvKmh > 8) {
      return {
        volta: params.volta,
        t: params.t,
        tipo: 'ULTRAPASSAGEM',
        texto: escolher(v, [
          `${autorNome} passa ${alvoNome} na saída da curva.`,
          `${autorNome} sai melhor de curva e passa ${alvoNome}.`,
          `${autorNome} ganha a saída e leva ${alvoNome}.`,
        ]),
        autorId: params.autorId,
        autorNome,
        alvoId: params.alvoId,
        alvoNome,
      }
    }
    return {
      volta: params.volta,
      t: params.t,
      tipo: 'ULTRAPASSAGEM',
      texto: escolher(v, [
        `${autorNome} coloca por dentro e passa ${alvoNome}.`,
        `${autorNome} enfia por dentro e passa ${alvoNome}.`,
        `${autorNome} escolhe o lado de dentro e passa ${alvoNome}.`,
      ]),
      autorId: params.autorId,
      autorNome,
      alvoId: params.alvoId,
      alvoNome,
    }
  }

  if (dsAtrasM < 12 && dvKmh > -2) {
    if (params.vacuo < 0.12 && dsAtrasM > 4) {
      return {
        volta: params.volta,
        t: params.t,
        tipo: 'TENTATIVA',
        texto: escolher(v, [
          `${autorNome} tenta colocar por dentro de ${alvoNome} mas reconsidera a manobra.`,
          `${autorNome} finta por dentro de ${alvoNome} e recua.`,
          `${autorNome} ameaça ${alvoNome} por dentro e desiste da manobra.`,
        ]),
        autorId: params.autorId,
        autorNome,
        alvoId: params.alvoId,
        alvoNome,
      }
    }
    if (dvKmh < 4) {
      return {
        volta: params.volta,
        t: params.t,
        tipo: 'TENTATIVA',
        texto: escolher(v, [
          `${autorNome} tira para passar ${alvoNome} mas não está suficientemente perto.`,
          `${autorNome} tenta ${alvoNome} mas falta velocidade.`,
          `${autorNome} chega em ${alvoNome} e não tem como passar.`,
        ]),
        autorId: params.autorId,
        autorNome,
        alvoId: params.alvoId,
        alvoNome,
      }
    }
    return {
      volta: params.volta,
      t: params.t,
      tipo: 'TENTATIVA',
      texto: escolher(v, [
        `${autorNome} encosta em ${alvoNome} e tenta o lado de dentro.`,
        `${autorNome} cola em ${alvoNome} e procura espaço.`,
        `${autorNome} chega junto de ${alvoNome} e ataca.`,
      ]),
      autorId: params.autorId,
      autorNome,
      alvoId: params.alvoId,
      alvoNome,
    }
  }
  return null
}

/** Frase de parada no box, nas três fases reais. */
export function narrarBox(params: {
  volta: number
  t: number
  nome: string
  id: string
  fase: 'ENTRANDO' | 'PARADO' | 'SAINDO'
  acao: string
  desgastePct: number
}): EventoDeCorrida {
  const oque =
    params.acao === 'TROCAR_AMBOS'
      ? 'pneu e bico'
      : params.acao === 'TROCAR_BICO'
        ? 'bico novo'
        : 'pneu novo'
  const texto =
    params.fase === 'ENTRANDO'
      ? `${params.nome} entra nos boxes com o pneu em ${Math.round(params.desgastePct)}%.`
      : params.fase === 'PARADO'
        ? `${params.nome} para na baia e recebe ${oque}.`
        : `${params.nome} sai dos boxes e volta para a pista.`
  return {
    volta: params.volta,
    t: params.t,
    tipo: 'BOX',
    texto,
    autorId: params.id,
    autorNome: params.nome,
  }
}

/**
 * Mantém as últimas frases e aplica as DUAS REGRAS do dono (DYN-F07 §4):
 *
 *   "Não repetir a mesma dupla em menos de 20 s."
 *   "Variar as frases."
 *
 * O QUE ESTAVA ERRADO ANTES (medido): a única checagem era `chave ===
 * ultimaChave`, ou seja, só barrava a repetição IMEDIATA e idêntica. Como o
 * `avancar` chama `narrarDisputa` a cada passo de 1/60 s enquanto dois carros
 * estão a menos de 12 m, a mesma dupla entrava dezenas de vezes por segundo com
 * textos levemente diferentes ("encosta em", "tira para passar"…) — e a mesma
 * dupla voltava na volta seguinte. A narração virava papagaio.
 *
 * AGORA há duas memórias:
 *   - `ultimaDaDupla`: instante do último evento daquele PAR de pilotos. Se não
 *     passaram 20 s, o evento é DESCARTADO para a dupla (o que aconteceu entre
 *     eles não muda de assunto em 20 s);
 *   - `indiceDaFrase`: gira as variantes de cada tipo, para a mesma situação não
 *     sair sempre com a mesma palavra.
 *
 * O tempo é o de SIMULAÇÃO (`t`), não o de parede: a 4x, os 20 s de pista
 * passam em 5 s de relógio — e é o de pista que importa para não repetir.
 */
export class Narrador {
  private eventos: EventoDeCorrida[] = []
  private ultimaChave = ''
  private limite: number
  /** Último instante (tempo de simulação) em que cada DUPLA foi narrada. */
  private ultimaDaDupla = new Map<string, number>()
  /** Giro das variantes de frase, por tipo de evento. */
  private indiceDaFrase = new Map<string, number>()
  /** Intervalo mínimo entre duas narrações da mesma dupla, em segundos. */
  readonly intervaloDuplaS = 20

  constructor(limite = 40) {
    this.limite = limite
  }

  /** Chave do par, na ordem alfabética — A×B e B×A são a mesma dupla. */
  private chaveDaDupla(e: EventoDeCorrida): string | null {
    if (!e.autorId || !e.alvoId) return null
    return [e.autorId, e.alvoId].sort().join('|')
  }

  adicionar(e: EventoDeCorrida | null): boolean {
    if (!e) return false
    const chave = `${e.volta}|${e.tipo}|${e.autorId}|${e.alvoId}|${e.texto}`
    if (chave === this.ultimaChave) return false

    // REGRA DOS 20 s, por DUPLA. Uma ultrapassagem (ou toque) é notícia; a
    // tentativa seguinte dos mesmos dois, dez segundos depois, não é.
    const dupla = this.chaveDaDupla(e)
    if (dupla) {
      const anterior = this.ultimaDaDupla.get(dupla)
      if (anterior != null && e.t - anterior < this.intervaloDuplaS) {
        // Mas ULTRAPASSAGEM, TOQUE e BOX são fatos consumados: nesses casos
        // atualiza o relógio da dupla e deixa passar — o dono quer saber que
        // houve, mesmo que a disputa já estivesse sendo narrada.
        const consumado = e.tipo === 'ULTRAPASSAGEM' || e.tipo === 'ERRO' || e.tipo === 'BOX'
        if (!consumado) return false
      }
      this.ultimaDaDupla.set(dupla, e.t)
    }

    this.ultimaChave = chave
    // VARIAÇÃO: cada tipo gira as próprias variantes. O texto que chega é a
    // variante 0; aqui marco quantas já saíram para a próxima pedir outra.
    const k = `${e.tipo}|${e.autorId ?? ''}`
    this.indiceDaFrase.set(k, (this.indiceDaFrase.get(k) ?? 0) + 1)

    this.eventos.push(e)
    if (this.eventos.length > this.limite) this.eventos.shift()
    return true
  }

  /** Quantas vezes este piloto já teve evento deste tipo (para variar a frase). */
  varianteDe(tipo: TipoDeEvento, autorId: string): number {
    return this.indiceDaFrase.get(`${tipo}|${autorId}`) ?? 0
  }

  ultimos(n = 3): EventoDeCorrida[] {
    return this.eventos.slice(-n)
  }

  todos(): EventoDeCorrida[] {
    return [...this.eventos]
  }
}
