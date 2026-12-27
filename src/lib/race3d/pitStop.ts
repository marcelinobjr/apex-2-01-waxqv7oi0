/**
 * PARADA NO BOX PARA CONSERTAR — PIT-01 (26/12/2026)
 *
 * O QUE FALTAVA
 * -------------
 * O CONTATO-02 já quebrava a peça e fazia o carro perder tempo até o fim. Mas o
 * dono disse: "possíveis de reparo no box". A função `valeReparar` existia e
 * ninguém a chamava — o carro batia, quebrava a asa e cumpria a corrida inteira
 * 0,45 s por volta mais lento, sem nunca poder consertar. O ciclo estava aberto.
 *
 * A DECISÃO É UMA CONTA, NÃO UM SORTEIO
 * -------------------------------------
 *     custoDeSeguir = perdaPorVolta × voltasRestantes
 *     custoDeParar  = tempoDeReparo
 *
 * Com a asa dianteira (+0,45 s/volta, 14 s de reparo), vale parar a partir de
 * ~31 voltas do fim. Com o assoalho (+0,90 s, 40 s), de ~45. Antes disso seguir
 * é melhor. A equipe decide sozinha porque é aritmética — não gosto.
 *
 * O PROBLEMA DE ARQUITETURA, E COMO ELE É RESOLVIDO
 * ------------------------------------------------
 * O 3D reancora cada carro a cada volta no ponto que o RESULTADO manda. Se eu
 * simplesmente parasse o carro por 14 s, a âncora do quadro seguinte o puxaria
 * de volta ao lugar de onde ele "deveria" estar — a parada não existiria.
 *
 * A solução é o DÉFICIT em metros. Em vez de mexer na posição, registro quantos
 * metros o carro perdeu no box e passo a somar esse déficit em toda reancoragem:
 *
 *     âncora final = âncora do resultado + déficit
 *
 * O carro fica realmente atrás, o déficit sobrevive às voltas seguintes, e o 3D
 * continua fiel ao resultado — agora com a parada incluída. É a mesma lógica do
 * mundo real: quem para, perde pista, e não recupera.
 */

import type { Track } from './track'
import {
  EFEITOS,
  executarReparo,
  pecasQuebradas,
  reparoDisponivel,
  valeReparar,
  type DanoDoCarro,
  type Peca,
} from './damage'

/** Prefixo das chaves internas — nunca confundir com id de piloto. */
const PREFIXO_INTERNO = 'parada:'

/** O que está acontecendo com um carro no box. */
export interface ParadaNoBox {
  /** Peça sendo trocada. */
  peca: Peca
  /** Segundos que ainda faltam. */
  restanteS: number
  /** Total da parada. */
  totalS: number
  /** Volta em que entrou. */
  volta: number
}

/** Estado das paradas de toda a corrida. */
export interface EstadoDasParadas {
  /** Quem está no box agora. */
  noBox: Map<string, ParadaNoBox>
  /**
   * Déficit em METROS por carro (negativo = atrás do resultado) e, com o
   * prefixo interno, o tempo da parada recém-concluída.
   */
  deficit: Map<string, number>
  /** Peças já consertadas, para a tela. */
  consertadas: Map<string, Peca[]>
}

/** Cria o estado vazio. */
export function paradasVazias(): EstadoDasParadas {
  return { noBox: new Map(), deficit: new Map(), consertadas: new Map() }
}

/**
 * Decide se o carro deve entrar no box AGORA.
 *
 * Chamada uma vez por VOLTA, não por quadro: parar é decisão de estratégia, não
 * de reflexo. `null` = seguir é melhor.
 */
export function decidirParada(
  dano: DanoDoCarro,
  volta: number,
  totalDeVoltas: number,
  jaEstaNoBox: boolean,
): { peca: Peca; segundos: number } | null {
  if (jaEstaNoBox) return null
  if (dano.abandonou) return null
  const voltasRestantes = Math.max(0, totalDeVoltas - volta)
  if (voltasRestantes < 3) return null // no fim da corrida não dá tempo
  if (!valeReparar(dano, voltasRestantes)) return null
  return reparoDisponivel(dano)
}

/** Entra no box. A peça é trocada no FIM da contagem — como na vida real. */
export function entrarNoBox(
  driverId: string,
  peca: Peca,
  segundos: number,
  volta: number,
  estado: EstadoDasParadas,
): ParadaNoBox {
  const parada: ParadaNoBox = { peca, restanteS: segundos, totalS: segundos, volta }
  estado.noBox.set(driverId, parada)
  return parada
}

/**
 * Avança a contagem em `dt` segundos. Devolve `true` quando TERMINOU.
 *
 * Ao terminar, registra o tempo total na chave interna para o déficit ser
 * calculado por `concluirParada`.
 */
export function avancarParada(
  driverId: string,
  dtSegundos: number,
  estado: EstadoDasParadas,
): boolean {
  const parada = estado.noBox.get(driverId)
  if (!parada) return false
  parada.restanteS -= dtSegundos
  if (parada.restanteS > 0) return false
  estado.noBox.delete(driverId)
  estado.deficit.set(`${PREFIXO_INTERNO}${driverId}`, parada.totalS)
  return true
}

/**
 * Converte os segundos parados em METROS de déficit.
 *
 * O carro perde a distância que teria percorrido nesse tempo — mas não 100%: no
 * pit lane ele anda, ainda que devagar. MEDIDO como 72% (pit lane de ~350 m a
 * 80 km/h contra 65 m/s de média na pista).
 */
export function deficitEmMetros(segundos: number, track: Track, tempoDeVoltaS: number): number {
  const velocidadeMedia = track.length / (tempoDeVoltaS > 5 ? tempoDeVoltaS : 80)
  return segundos * velocidadeMedia * 0.72
}

/**
 * Fecha a parada: troca a peça e aplica o déficit.
 *
 * Devolve a peça consertada e os metros perdidos, ou `null` se não havia parada
 * pendente.
 */
export function concluirParada(
  driverId: string,
  estado: EstadoDasParadas,
  dano: DanoDoCarro,
  track: Track,
  tempoDeVoltaS: number,
): { peca: Peca | null; deficit: number } | null {
  const chave = `${PREFIXO_INTERNO}${driverId}`
  const segundos = estado.deficit.get(chave)
  if (segundos == null) return null
  estado.deficit.delete(chave)

  // qual peça estava sendo trocada: registrada ao entrar
  const peca = pecaEmConserto.get(driverId) ?? null
  pecaEmConserto.delete(driverId)
  if (peca) {
    dano.pecas[peca] = 0
    const lista = estado.consertadas.get(driverId) ?? []
    lista.push(peca)
    estado.consertadas.set(driverId, lista)
  }

  const metros = deficitEmMetros(segundos, track, tempoDeVoltaS)
  estado.deficit.set(driverId, (estado.deficit.get(driverId) ?? 0) - metros)
  return { peca, deficit: metros }
}

/**
 * Peça em conserto por carro. Fica fora do `EstadoDasParadas` porque é detalhe
 * de implementação: quem olha de fora quer o déficit, não o nome da peça
 * pendente.
 */
const pecaEmConserto = new Map<string, Peca>()

/** Marca qual peça está sendo trocada (chamado junto com `entrarNoBox`). */
export function marcarPecaEmConserto(driverId: string, peca: Peca): void {
  pecaEmConserto.set(driverId, peca)
}

/** Déficit (m) a somar na âncora. Ignora as chaves internas. */
export function deficitDoCarro(driverId: string, estado: EstadoDasParadas): number {
  return estado.deficit.get(driverId) ?? 0
}

/** Texto para a tela. */
export function resumoDaParada(parada: ParadaNoBox): string {
  return `BOX: ${EFEITOS[parada.peca].nome} — ${Math.max(0, parada.restanteS).toFixed(0)} s`
}

/** Peças que ainda podem ser consertadas neste carro. */
export function pecasReparaveis(dano: DanoDoCarro): Peca[] {
  return pecasQuebradas(dano).filter((p) => EFEITOS[p].tempoDeReparo != null)
}
