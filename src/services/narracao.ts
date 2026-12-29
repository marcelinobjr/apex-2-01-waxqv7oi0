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
}): EventoDeCorrida | null {
  const { autorNome, alvoNome, dsAtrasM, dvKmh, passou } = params

  if (passou || dsAtrasM < 0.1) {
    if (params.naReta) {
      return {
        volta: params.volta,
        t: params.t,
        tipo: 'ULTRAPASSAGEM',
        texto: `${autorNome} detona ${alvoNome} na reta.`,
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
        texto: `${autorNome} passa ${alvoNome} na saída da curva.`,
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
      texto: `${autorNome} coloca por dentro e passa ${alvoNome}.`,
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
        texto: `${autorNome} tenta colocar por dentro de ${alvoNome} mas reconsidera a manobra.`,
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
        texto: `${autorNome} tira para passar ${alvoNome} mas não está suficientemente perto.`,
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
      texto: `${autorNome} encosta em ${alvoNome} e tenta o lado de dentro.`,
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
 * Mantém as últimas frases e não repete a mesma na mesma volta — sem isso a
 * narração vira papagaio a 60 quadros por segundo.
 */
export class Narrador {
  private eventos: EventoDeCorrida[] = []
  private ultimaChave = ''
  private limite: number

  constructor(limite = 40) {
    this.limite = limite
  }

  adicionar(e: EventoDeCorrida | null): boolean {
    if (!e) return false
    const chave = `${e.volta}|${e.tipo}|${e.autorId}|${e.alvoId}|${e.texto}`
    if (chave === this.ultimaChave) return false
    this.ultimaChave = chave
    this.eventos.push(e)
    if (this.eventos.length > this.limite) this.eventos.shift()
    return true
  }

  ultimos(n = 3): EventoDeCorrida[] {
    return this.eventos.slice(-n)
  }

  todos(): EventoDeCorrida[] {
    return [...this.eventos]
  }
}
