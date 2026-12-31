/**
 * DYN-00B (31/12/2026) — INSTRUMENTAÇÃO DE DIAGNÓSTICO DA MOVIMENTAÇÃO DOS CARROS.
 *
 * Baseado no relatório `docs/DYN-00A-auditoria-movimentacao.md` (v0.0.1062, 46a82f9).
 * Diagnóstico EXCLUSIVO — NÃO corrige H1/H2/H3/H4, NÃO altera física, tempos,
 * separação do grid, relógios, fallbacks, motores, traçados ou imagens.
 *
 * ── DYN-00B.2a (31/12/2026) — RELÓGIOS ───────────────────────────────────
 * Os relógios e as DURAÇÕES REAIS da corrida chegam ao serviço vindos da
 * RaceLivePage. Nenhum relógio novo é criado: são os existentes, medidos.
 *
 * ── DYN-00B.2b (31/12/2026) — TEMPOS INDIVIDUAIS ─────────────────────────
 * Por ID ESTÁVEL de piloto, com origem declarada de cada número
 * (REAL / DERIVADO / INDISPONIVEL — nunca zero fictício):
 *   - tempo individual da volta      (REAL: `lapTimeS` do motor)
 *   - tempo individual acumulado     (DERIVADO: acumulado até o instante t)
 *   - número da volta individual     (DERIVADO de `posicaoEm`)
 *   - fração individual da volta     (DERIVADO de `posicaoEm`)
 *   - progressão acumulada em metros (REAL, do estado do motor)
 *   - gap esportivo atual            (REAL, do frame esportivo)
 *
 * A DERIVAÇÃO usa `posicaoEm()` de `raceTrackPosition.ts` — a MESMA função que
 * o mapa usa para posicionar os carros. Não há segundo cálculo de posição.
 *
 * ── CONFERÊNCIA SEMÂNTICA DOS RELÓGIOS (DYN-00B.2b) ──────────────────────
 * Os nomes separam quatro coisas que NÃO são a mesma grandeza:
 *   tempoSimuladoDaSelecaoFrameS → tempo ESPORTIVO (equivalente em segundos do
 *        motor) da volta que determinou o frame. O frame é escolhido por
 *        ÍNDICE DE VOLTA (`Math.floor(visualLapProgress)`), e isso está
 *        declarado em `selecaoDoFramePor` — era o erro da 2a, que chamava de
 *        "tempo do frame" o NÚMERO da volta (`currentFrame.lap`).
 *   tempoSimuladoDasPosicoesS → relógio ESPORTIVO do motor (`tempoMotorS`).
 *   tempoCalculoFrameMs / tempoCalculoPosicoesMs → DURAÇÃO COMPUTACIONAL
 *        (custo de `useMemo`). Milissegundos de CPU, nunca relógio esportivo.
 *   latenciaExibicaoMs → do avanço do relógio até o quadro ser pintado.
 *
 * REGRAS RÍGIDAS:
 *   - DESLIGADO por padrão. Acionável em runtime SEM rebuild (querystring `?diagmov=1`
 *     ou `window.__apexDiagMov` no console).
 *   - Disponível SOMENTE em dev/preview (`import.meta.env.DEV` OU flag de build
 *     `VITE_APEX_DIAGNOSTICO`). Zero no build de produção padrão.
 *   - ZERO request ao servidor por frame. ZERO persistência no banco.
 *   - ZERO interferência no resultado esportivo: nenhum estado, tempo, posição,
 *     ordem ou relógio é escrito por este módulo. Toda coleta é LEITURA.
 *   - NENHUM log por frame quando desligado — o custo do caminho desligado é
 *     UMA comparação booleana por chamada de coleta.
 *
 * HIPÓTESES INSTRUMENTADAS (do relatório DYN-00A):
 *   H1 — descarte da separação inicial do grid (`acumularTempos` soma só
 *        `lapTimeS`). EVIDENCIADO, não corrigido.
 *   H2 — acionamento PERMANENTE do fallback legado `leaderFrac/gapFrac`.
 *   H3 — relógios incoerentes (motor × relógio visual × prova estimada).
 *   H4 — deltas ~0,3%/volta pouco perceptíveis.
 *
 * O painel de diagnóstico é `DiagnosticoMovimentacaoPanel` (src/components/race/).
 * Testes: `src/data/isolatedDyn00BTests.ts` (I01–I06).
 */

import { posicaoEm, type TemposPorCarro } from './raceTrackPosition'

// ---------------------------------------------------------------------------
// 1. PORTA DE ACESSO — LIGADA/DESLIGADA em runtime, sem rebuild
// ---------------------------------------------------------------------------

/** Build de preview/dev: liga a possibilidade do diagnóstico. */
const PORTA_DE_BUILD_ABERTA: boolean =
  Boolean(import.meta.env.DEV) || Boolean(import.meta.env.VITE_APEX_DIAGNOSTICO)

const CHAVE_QUERYSTRING = 'diagmov'
const CHAVE_STORAGE = 'apex-diag-movimentacao'

export type ModoFonteAtivacao = 'QUERYSTRING' | 'CONSOLE' | 'STORAGE' | 'NENHUM'

interface EstadoDaPorta {
  ligado: boolean
  fonte: ModoFonteAtivacao
}

let estado: EstadoDaPorta = { ligado: false, fonte: 'NENHUM' }
const ouvintes = new Set<(ligado: boolean) => void>()
let ultimoEstadoRelogio = 'INDISPONIVEL'

function lerQuerystring(): boolean {
  if (typeof window === 'undefined' || !window.location) return false
  try {
    const q = new URLSearchParams(window.location.search)
    const valor = q.get(CHAVE_QUERYSTRING)
    if (valor === null) return false
    return valor === '' || valor === '1' || valor === 'true'
  } catch {
    return false
  }
}

function lerStorage(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage?.getItem(CHAVE_STORAGE) === '1'
  } catch {
    return false
  }
}

function gravarStorage(ligado: boolean): void {
  if (typeof window === 'undefined') return
  try {
    if (ligado) window.localStorage?.setItem(CHAVE_STORAGE, '1')
    else window.localStorage?.removeItem(CHAVE_STORAGE)
  } catch {
    /* localStorage indisponível — a sessão continua válida */
  }
}

/** Estado ATUAL da porta (para o painel e para os testes). */
export function estadoDaPorta(): {
  disponivel: boolean
  ligado: boolean
  fonte: ModoFonteAtivacao
} {
  return {
    disponivel: PORTA_DE_BUILD_ABERTA,
    ligado: estado.ligado,
    fonte: estado.fonte,
  }
}

/**
 * LIGA/DESLIGA em runtime. Retorna o estado final. Sem rebuild: o painel
 * subscreve via `aoMudarPorta`.
 */
export function definirDiagnostico(ligado: boolean, fonte: ModoFonteAtivacao = 'CONSOLE'): boolean {
  if (!PORTA_DE_BUILD_ABERTA) return false
  if (estado.ligado === ligado) return ligado
  estado = { ligado, fonte: ligado ? fonte : 'NENHUM' }
  gravarStorage(ligado)
  registrarEvento({
    tipo: 'PORTA_DIAGNOSTICO',
    detalhe: ligado ? `Diagnóstico LIGADO via ${fonte}` : 'Diagnóstico DESLIGADO',
    tempoS: 0,
  })
  for (const fn of ouvintes) {
    try {
      fn(ligado)
    } catch {
      /* ouvinte com erro não derruba a notificação aos demais */
    }
  }
  return ligado
}

/** Subscreve mudanças de estado da porta (para o painel React). */
export function aoMudarPorta(fn: (ligado: boolean) => void): () => void {
  ouvintes.add(fn)
  return () => ouvintes.delete(fn)
}

/** Inicialização (uma vez, ao importar o módulo): consulta querystring e storage. */
if (PORTA_DE_BUILD_ABERTA && typeof window !== 'undefined') {
  if (lerQuerystring()) {
    estado = { ligado: true, fonte: 'QUERYSTRING' }
  } else if (lerStorage()) {
    estado = { ligado: true, fonte: 'STORAGE' }
  }
}

/** Alias de console: `window.__apexDiagMov(true|false|undefined)` */
declare global {
  interface Window {
    __apexDiagMov?: (ligar?: boolean) => boolean
  }
}
if (typeof window !== 'undefined' && !window.__apexDiagMov) {
  window.__apexDiagMov = (ligar?: boolean) => definirDiagnostico(ligar ?? !estado.ligado, 'CONSOLE')
}

/** Guarda barato: false = nada a coletar, nenhum custo além desta comparação. */
export function diagnosticoAtivo(): boolean {
  return PORTA_DE_BUILD_ABERTA && estado.ligado
}

// ---------------------------------------------------------------------------
// 2. AMOSTRAGEM, LIMITE DE MEMÓRIA, EVENTOS
// ---------------------------------------------------------------------------

export const AMOSTRAS_POR_SEGUNDO_PADRAO = 5
export const AMOSTRAS_POR_SEGUNDO_MAX = 10
export const LIMITE_MEMORIA_AMOSTRAS = 2000
export const LIMITE_MEMORIA_EVENTOS = 500

/** Eventos relevantes da corrida de movimentação. */
export type TipoEvento =
  | 'MUDANCA_DE_VOLTA'
  | 'MUDANCA_DE_VELOCIDADE'
  | 'ACIONAMENTO_FALLBACK'
  | 'RECUPERACAO_ESTADO_INDIVIDUAL'
  | 'INICIALIZACAO_RELOGIO'
  | 'ENTRADA_BOXES'
  | 'SAIDA_BOXES'
  | 'PORTA_DIAGNOSTICO'
  | 'OBSERVACAO_MAPA'
  | 'GRID_INICIAL'

export interface EventoDiagnostico {
  tipo: TipoEvento
  tempoS: number
  detalhe: string
  instanteMs: number
}

/**
 * ORIGEM DE CADA NÚMERO — responde "isto é medido, deduzido ou não existe?".
 *   REAL         — veio pronto de uma fonte da corrida (frame, estado, grid).
 *   DERIVADO     — calculado a partir de dados reais (ex.: acumulado até t).
 *   INDISPONIVEL — a fonte não tem o dado; o campo fica `null`, nunca 0.
 */
export type OrigemDoDado = 'REAL' | 'DERIVADO' | 'INDISPONIVEL'

/** Por que o frame esportivo é o que é: hoje a escolha é por ÍNDICE DE VOLTA. */
export type SelecaoDoFramePor = 'INDICE_DE_VOLTA' | 'INDISPONIVEL'

/** Linha de amostra: um instante observado de toda a cadeia. */
export interface AmostraDiagnostico {
  instanteMs: number

  // --- relógios ESPORTIVOS (segundos do motor) -----------------------------
  /** Relógio do MOTOR (DYN-01). É o tempo que rege as posições. */
  tempoMotorS: number
  /** DYN-00B.2b — tempo simulado que determinou o frame (equivalente em s do motor). */
  tempoSimuladoDaSelecaoFrameS: number
  /** DYN-00B.2b — relógio simulado que determinou as posições (= tempoMotorS). */
  tempoSimuladoDasPosicoesS: number
  visualLapProgress: number
  provaEstimadaPeloRelogioS: number
  voltasDoMotor: number
  voltaAtual: number
  voltasTotais: number
  velocidadeReproducao: number
  pausado: boolean
  relogioDoMotor: string

  // --- seleção do frame ----------------------------------------------------
  /** DYN-00B.2b — número da volta do frame esportivo (era o campo mal nomeado da 2a). */
  lapDoFrameEsportivo: number | null
  /** DYN-00B.2b — como o frame foi escolhido (índice de volta, não por tempo). */
  selecaoDoFramePor: SelecaoDoFramePor
  tempoDoFrameEsportivoS: number

  // --- DURAÇÃO COMPUTACIONAL (ms de CPU — NUNCA relógio esportivo) ---------
  /** ms gastos para SELECIONAR o frame esportivo. */
  tempoCalculoFrameMs: number
  /** ms gastos para CALCULAR as posições (montarEstados). */
  tempoCalculoPosicoesMs: number
  /** ms do ciclo completo de coleta observado pela RaceLivePage. */
  tempoCicloMs: number

  // --- LATÊNCIA (do relógio até a tela) ------------------------------------
  /** ms do avanço do relógio até o quadro pintado. */
  latenciaExibicaoMs: number

  // --- carros --------------------------------------------------------------
  carrosRecebidos: number
  estadosIndividuaisValidos: number
  carrosMotor: number
  carrosFallback: number
  ocorrenciasFallbackAcumuladas: number
  carrosCoincidentes: number
  estadosInvalidos: number
  gapsIniciaisRegistrados: number
  gapsIniciaisIndisponiveis: number
  dispersaoGridMetros: number
  diferencaRelogiosS: number
  /** DYN-00B.2b — carros com tempo individual da volta REAL disponível. */
  carrosComTempoIndividual: number
  /** DYN-00B.2b — carros sem tabela de tempos (tempo individual INDISPONÍVEL). */
  carrosSemTempoIndividual: number
  carros: RegistroPorCarro[]
}

/**
 * GAP INICIAL DO GRID — DYN-00B.2a.
 *
 * `null` = informação INDISPONÍVEL (o grid não trouxe o campo, ou o piloto não
 * está no grid). `0` = ZERO LEGÍTIMO (o piloto largou na pole: gap ao líder 0).
 */
export type GapInicialS = number | null

/** De onde veio o gap inicial de um piloto. */
export type OrigemGapInicial = 'GRID_SPRINT' | 'GRID_OFICIAL' | 'GRID_SIMULADO' | 'INDISPONIVEL'

export interface RegistroPorCarro {
  // --- identificação -------------------------------------------------------
  driverId: string
  equipe: string
  posicaoLargada: number
  /** Posição esportiva no frame atual (1 = líder). REAL do frame; null se ausente. */
  posicaoEsportiva: number | null

  // --- DYN-00B.2b: TEMPOS INDIVIDUAIS (null = indisponível) ----------------
  /** Tempo da volta em que está, em s. REAL: `lapTimeS` do motor. */
  tempoIndividualDaVoltaS: number | null
  /** Tempo acumulado até este instante, em s. DERIVADO de `posicaoEm`. */
  tempoAcumuladoS: number | null
  /** Número da volta individual. DERIVADO de `posicaoEm`. */
  voltaIndividual: number | null
  /** Fração da volta CALCULADA pelo motor (0..1). DERIVADO de `posicaoEm`. */
  fracaoCalculada: number | null
  /** Fração que o mapa efetivamente RENDERIZOU (0..1). REAL do renderizador. */
  fracaoRenderizada: number | null
  /** Progressão acumulada em metros. REAL do estado do motor. */
  progressaoAcumuladaM: number | null
  /** Progressão acumulada em voltas (volta + fração). DERIVADO. */
  progressaoAcumuladaVoltas: number | null
  /** Origem declarada de cada número acima. */
  origens: OrigensDoCarro

  // --- gap -----------------------------------------------------------------
  gapInicialGridS: GapInicialS
  gapInicialOrigem: OrigemGapInicial
  /** H1 — o gap inicial NÃO entra no cálculo da movimentação. */
  gapInicialParticipaDoCalculo: boolean
  /** Gap ao líder no frame esportivo atual (s). REAL. */
  gapEsportivoAtualS: number | null

  // --- mecanismo -----------------------------------------------------------
  mecanismo: 'MOTOR' | 'FALLBACK'
  motivoFallback: string
  fracaoRecebidaDoMotor: number | null
  fracaoAposProcessamento: number | null

  // --- coordenadas ---------------------------------------------------------
  coordenadaFinalX: number | null
  coordenadaFinalY: number | null
  origemDaPosicao: 'ESTADO_MOTOR' | 'LEADER_FRAC_GAP_FRAC' | 'BOX' | 'SEM_ESTADO'

  // --- estado --------------------------------------------------------------
  naPista: boolean
  nosBoxes: boolean
  /** Distância acumulada do estado do motor (m). REAL. */
  distanciaAcumuladaM: number | null
  velocidadeDerivadaMS: number | null
  tempoVoltaIndividualS: number | null
  diferencaCoordenadas: number
}

/** Origem de cada número individual — para não confundir medido com deduzido. */
export interface OrigensDoCarro {
  tempoIndividualDaVoltaS: OrigemDoDado
  tempoAcumuladoS: OrigemDoDado
  voltaIndividual: OrigemDoDado
  fracaoCalculada: OrigemDoDado
  fracaoRenderizada: OrigemDoDado
  progressaoAcumuladaM: OrigemDoDado
  progressaoAcumuladaVoltas: OrigemDoDado
  gapEsportivoAtualS: OrigemDoDado
  coordenadas: OrigemDoDado
}

const amostras: AmostraDiagnostico[] = []
const eventos: EventoDiagnostico[] = []
const ocorrenciasFallbackPorCarro = new Map<string, number>()
let capturando = false
let ultimoInstanteAmostraMs = 0
let intervaloMinimoMs = 1000 / AMOSTRAS_POR_SEGUNDO_PADRAO
let ultimoEventoMs = 0

/** Configura a taxa de amostragem (5–10 amostras/s). Fora da faixa, ignora. */
export function definirAmostragem(amostrasPorSegundo: number): boolean {
  if (!Number.isFinite(amostrasPorSegundo)) return false
  if (
    amostrasPorSegundo < AMOSTRAS_POR_SEGUNDO_PADRAO ||
    amostrasPorSegundo > AMOSTRAS_POR_SEGUNDO_MAX
  )
    return false
  intervaloMinimoMs = 1000 / amostrasPorSegundo
  return true
}

export function capturandoAgora(): boolean {
  return capturando
}

/** Volta atual do motor (para detecção de mudança de volta no loop de captura). */
export function registrarMudancaDeVolta(novaVolta: number, tempoS: number): void {
  registrarEvento({
    tipo: 'MUDANCA_DE_VOLTA',
    detalhe: `Volta do motor: ${novaVolta}`,
    tempoS,
  })
}

/** Registra mudança de velocidade de reprodução (1x/2x/4x). */
export function registrarMudancaDeVelocidade(novaVelocidade: number, tempoS: number): void {
  registrarEvento({
    tipo: 'MUDANCA_DE_VELOCIDADE',
    detalhe: `Velocidade de reprodução: ${novaVelocidade}x`,
    tempoS,
  })
}

export function iniciarCaptura(): void {
  capturando = true
  ultimoInstanteAmostraMs = 0
  ultimoEventoMs = 0
  registrarEvento({ tipo: 'INICIALIZACAO_RELOGIO', detalhe: 'Captura iniciada', tempoS: 0 })
}

export function pararCaptura(): void {
  capturando = false
  registrarEvento({ tipo: 'INICIALIZACAO_RELOGIO', detalhe: 'Captura parada', tempoS: 0 })
}

export function limparCaptura(): void {
  amostras.length = 0
  eventos.length = 0
  ocorrenciasFallbackPorCarro.clear()
  ultimoInstanteAmostraMs = 0
  ultimoEventoMs = 0
}

export function amostrasColetadas(): AmostraDiagnostico[] {
  return amostras
}

export function eventosColetados(): EventoDiagnostico[] {
  return eventos
}

export function ocorrenciasFallbackTotal(): number {
  let total = 0
  for (const n of ocorrenciasFallbackPorCarro.values()) total += n
  return total
}

export function ocorrenciasFallbackPorCarroLista(): Array<{ driverId: string; total: number }> {
  return Array.from(ocorrenciasFallbackPorCarro.entries()).map(([driverId, total]) => ({
    driverId,
    total,
  }))
}

/** Registra um evento relevante — deduplicado por 200 ms para não spammar. */
export function registrarEvento(params: {
  tipo: TipoEvento
  detalhe: string
  tempoS: number
}): void {
  const agora = Date.now()
  if (agora - ultimoEventoMs < 200) return
  ultimoEventoMs = agora
  if (eventos.length >= LIMITE_MEMORIA_EVENTOS) eventos.shift()
  eventos.push({
    tipo: params.tipo,
    detalhe: params.detalhe,
    tempoS: params.tempoS,
    instanteMs: agora,
  })
}

// ---------------------------------------------------------------------------
// 2b. GAP INICIAL DO GRID — registro vindo da RaceLivePage (DYN-00B.2a)
// ---------------------------------------------------------------------------

export interface EntradaGridInicial {
  driverId: string
  posicaoLargada: number
  /** `null` quando o grid não trouxe o campo — NUNCA 0 por omissão. */
  gapInicialGridS: GapInicialS
  origem: OrigemGapInicial
}

const gridInicial = new Map<string, EntradaGridInicial>()
let origemDoGridAtual: OrigemGapInicial = 'INDISPONIVEL'

/**
 * Registra o gap inicial do grid, por ID ESTÁVEL de piloto.
 *
 * Chamado pela RaceLivePage a cada mudança de grid. Fora isso, é leitura pura.
 * Não altera o cálculo das posições: o acumulado do motor continua somando
 * somente `lapTimeS` (é exatamente H1 — registrado, não corrigido).
 */
export function registrarGridInicial(
  entradas: EntradaGridInicial[],
  origem: OrigemGapInicial,
): void {
  gridInicial.clear()
  origemDoGridAtual = origem
  let comValor = 0
  let indisponiveis = 0
  for (const e of entradas) {
    if (!e || !e.driverId) continue
    const valor =
      e.gapInicialGridS === null || !Number.isFinite(e.gapInicialGridS as number)
        ? null
        : Number(e.gapInicialGridS)
    gridInicial.set(e.driverId, {
      driverId: e.driverId,
      posicaoLargada: Number.isFinite(e.posicaoLargada) ? Number(e.posicaoLargada) : 0,
      gapInicialGridS: valor,
      origem: e.origem,
    })
    if (valor === null) indisponiveis++
    else comValor++
  }
  registrarEvento({
    tipo: 'GRID_INICIAL',
    detalhe: `Grid inicial registrado (${origem}): ${comValor} com gap, ${indisponiveis} indisponível(is)`,
    tempoS: 0,
  })
}

/** Origem do grid em vigor (para a amostra). */
export function origemDoGapInicial(): OrigemGapInicial {
  return origemDoGridAtual
}

/** Gap inicial registrado para um piloto (null quando não há informação). */
export function gapInicialRegistrado(driverId: string): EntradaGridInicial | null {
  return gridInicial.get(driverId) ?? null
}

/** Contagem rápida do registro do grid (para a amostra). */
export function contagemGapsIniciais(): { registrados: number; indisponiveis: number } {
  let registrados = 0
  let indisponiveis = 0
  for (const e of gridInicial.values()) {
    if (e.gapInicialGridS === null) indisponiveis++
    else registrados++
  }
  return { registrados, indisponiveis }
}

/** Limpa o registro do grid (troca de prova/carreira). */
export function limparGridInicial(): void {
  gridInicial.clear()
  origemDoGridAtual = 'INDISPONIVEL'
}

// ---------------------------------------------------------------------------
// 2c. TEMPOS INDIVIDUAIS — tabela do motor registrada pela RaceLivePage
// ---------------------------------------------------------------------------
//
// A tabela é a MESMA que posiciona os carros (`acumularTempos(lapFrames)`).
// Aqui ela é só LIDA: `posicaoEm` é a função pura do motor que inverte o
// acumulado. Não existe segundo cálculo de posição neste módulo.

let temposDoMotor: TemposPorCarro | null = null

/**
 * Registra a tabela de tempos do motor. Chamado uma vez por corrida (e quando
 * `lapFrames` muda). Não copia nem altera: guarda a referência.
 */
export function registrarTemposDoMotor(tempos: TemposPorCarro | null): void {
  temposDoMotor = tempos
}

/** A tabela em vigor (para teste e para o painel). `null` = indisponível. */
export function temposRegistrados(): TemposPorCarro | null {
  return temposDoMotor
}

/**
 * TEMPO INDIVIDUAL de um piloto num instante do motor.
 *
 * Devolve `null` em cada campo que a fonte não tiver — nunca 0.
 * `posicaoEm` é a função real do motor; o acumulado até `t` é
 * `acumuladoAntes + fracao × tempoDaVolta` (DERIVADO, não inventado).
 */
export function tempoIndividualDe(
  driverId: string,
  t: number,
): {
  tempoDaVoltaS: number | null
  tempoAcumuladoS: number | null
  volta: number | null
  fracao: number | null
} {
  const acumulado = temposDoMotor?.acumulado?.[driverId]
  if (!acumulado || acumulado.length === 0) {
    return { tempoDaVoltaS: null, tempoAcumuladoS: null, volta: null, fracao: null }
  }
  if (!Number.isFinite(t) || t < 0) {
    return { tempoDaVoltaS: null, tempoAcumuladoS: null, volta: null, fracao: null }
  }
  const pos = posicaoEm(acumulado, t)
  const tempoDaVolta = pos.tempoDaVolta > 0 ? pos.tempoDaVolta : null
  return {
    tempoDaVoltaS: tempoDaVolta,
    tempoAcumuladoS: tempoDaVolta === null ? null : pos.acumuladoAntes + pos.fracao * tempoDaVolta,
    volta: pos.volta,
    fracao: pos.fracao,
  }
}

// ---------------------------------------------------------------------------
// 3. EXPORTAÇÃO — JSON ou CSV, analisável fora do app
// ---------------------------------------------------------------------------

export function exportarJson(): string {
  const contagem = contagemGapsIniciais()
  return JSON.stringify(
    {
      modulo: 'DYN-00B — diagnosticoMovimentacao (DYN-00B.2b)',
      versao: '0.0.3',
      capturadoEm: new Date().toISOString(),
      amostragemPorSegundo: Math.round(1000 / intervaloMinimoMs),
      totalAmostras: amostras.length,
      totalEventos: eventos.length,
      ocorrenciasFallbackTotais: ocorrenciasFallbackTotal(),
      temposDoMotorDisponiveis: Boolean(temposDoMotor),
      gridInicial: {
        origem: origemDoGridAtual,
        pilotosComGap: contagem.registrados,
        pilotosSemGap: contagem.indisponiveis,
        entradas: Array.from(gridInicial.values()),
      },
      amostras,
      eventos,
    },
    null,
    2,
  )
}

const CABECALHO_CSV: Array<
  | keyof RegistroPorCarro
  | 'instanteMs'
  | 'tempoMotorS'
  | 'visualLapProgress'
  | 'voltaAtual'
  | 'mecanismoRenderizado'
> = [
  'instanteMs',
  'tempoMotorS',
  'visualLapProgress',
  'voltaAtual',
  'driverId',
  'posicaoLargada',
  'tempoIndividualDaVoltaS',
  'tempoAcumuladoS',
  'voltaIndividual',
  'fracaoCalculada',
  'fracaoRenderizada',
  'progressaoAcumuladaM',
  'progressaoAcumuladaVoltas',
  'gapInicialGridS',
  'gapInicialOrigem',
  'gapInicialParticipaDoCalculo',
  'gapEsportivoAtualS',
  'mecanismo',
  'motivoFallback',
  'coordenadaFinalX',
  'coordenadaFinalY',
  'origemDaPosicao',
]

function escaparCsv(valor: unknown): string {
  // null continua vazio no CSV (nunca vira "0"): zero e indisponível são distintos.
  const s = valor === null || valor === undefined ? '' : String(valor)
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function exportarCsv(): string {
  const linhas: string[] = []
  linhas.push(CABECALHO_CSV.join(','))
  for (const amostra of amostras) {
    for (const c of amostra.carros) {
      linhas.push(
        [
          amostra.instanteMs,
          amostra.tempoMotorS,
          amostra.visualLapProgress,
          amostra.voltaAtual,
          ...CABECALHO_CSV.slice(4).map((k) => escaparCsv(c[k as keyof RegistroPorCarro])),
        ].join(','),
      )
    }
  }
  return linhas.join('\n')
}

// ---------------------------------------------------------------------------
// 4. COLETA — alimentada por RaceLivePage (relógios) e CircuitLiveMap (posições)
// ---------------------------------------------------------------------------

export interface ObservacaoDoRelogio {
  tempoMotorS: number
  visualLapProgress: number
  provaEstimadaPeloRelogioS: number
  /**
   * DYN-00B.2b — tempo simulado (s do motor) da volta que determinou o frame.
   * Equivalente da seleção por índice de volta; NÃO é uma medição do seletor.
   */
  tempoSimuladoDaSelecaoFrameS: number
  /** Número da volta do frame esportivo (não é tempo!). */
  lapDoFrameEsportivo: number | null
  velocidadeReproducao: number
  playing: boolean
  voltasDoMotor: number
  voltaAtual: number
  voltasTotais: number
  /** ms de CPU para selecionar o frame. */
  tempoCalculoFrameMs: number
  /** ms de CPU para calcular as posições. */
  tempoCalculoPosicoesMs: number
  /** ms do avanço do relógio até o quadro pintado. */
  latenciaExibicaoMs: number
  /** ms do ciclo de coleta observado. */
  tempoCicloMs: number
}

export interface CarroObservado {
  driverId: string
  equipe: string
  posicaoLargada: number
  /** Posição ESPORTIVA no frame atual (1 = líder). REAL; null quando ausente. */
  posicaoEsportiva: number | null
  /** Pode vir nulo do mapa (ele não tem o grid); a RaceLivePage complementa. */
  gapInicialGridS: GapInicialS
  /** Gap ao líder do frame esportivo (s). `null` = indisponível. */
  gapEsportivoAtualS: number | null
  tempoVoltaIndividualS: number | null
  tempoAcumuladoS: number | null
  voltaIndividual: number | null
  fracaoIndividual: number | null
  distanciaAcumuladaM: number | null
  velocidadeDerivadaMS: number | null
  /** MOTOR: posicionado pelo estado do tempo do motor. FALLBACK: leaderFrac/gapFrac. */
  mecanismo: 'MOTOR' | 'FALLBACK'
  motivoFallback: string
  fracaoRecebidaDoMotor: number | null
  fracaoAposProcessamento: number | null
  coordenadaFinalX: number | null
  coordenadaFinalY: number | null
  origemDaPosicao: RegistroPorCarro['origemDaPosicao']
  diferencaCoordenadas: number
  naPista: boolean
  nosBoxes: boolean
}

/** Tela do frame esportivo (tempo do motor no momento da geração do frame). */
export interface ResumoDoFrame {
  tempoDoFrameS: number
  carrosRecebidos: number
  estadosIndividuaisValidos: number
  carrosCoincidentes: number
  estadosInvalidos: number
}

/** Observação a cada passo do relógio do motor — chamado SÓ quando o diagnóstico está ativo. */
export function observarRelogio(obs: ObservacaoDoRelogio): void {
  if (!capturando) return
  const agora = Date.now()
  if (agora - ultimoInstanteAmostraMs < intervaloMinimoMs) return
  ultimoInstanteAmostraMs = agora

  const relogio = classificarRelogio(obs)
  // H3: evento SÓ na TRANSIÇÃO do estado do relógio — nunca um por amostra.
  if (relogio !== ultimoEstadoRelogio) {
    registrarEvento({
      tipo: 'INICIALIZACAO_RELOGIO',
      detalhe: `Estado do relógio do motor: ${relogio} (antes: ${ultimoEstadoRelogio})`,
      tempoS: obs.tempoMotorS,
    })
    ultimoEstadoRelogio = relogio
  }

  pendente = {
    instanteMs: agora,
    tempoMotorS: obs.tempoMotorS,
    tempoSimuladoDaSelecaoFrameS: obs.tempoSimuladoDaSelecaoFrameS,
    tempoSimuladoDasPosicoesS: obs.tempoMotorS,
    visualLapProgress: obs.visualLapProgress,
    provaEstimadaPeloRelogioS: obs.provaEstimadaPeloRelogioS,
    voltasDoMotor: obs.voltasDoMotor,
    voltaAtual: obs.voltaAtual,
    voltasTotais: obs.voltasTotais,
    velocidadeReproducao: obs.velocidadeReproducao,
    pausado: !obs.playing,
    relogioDoMotor: relogio,
    lapDoFrameEsportivo: obs.lapDoFrameEsportivo,
    selecaoDoFramePor: obs.lapDoFrameEsportivo === null ? 'INDISPONIVEL' : 'INDICE_DE_VOLTA',
    tempoDoFrameEsportivoS: obs.tempoSimuladoDaSelecaoFrameS,
    tempoCalculoFrameMs: obs.tempoCalculoFrameMs,
    tempoCalculoPosicoesMs: obs.tempoCalculoPosicoesMs,
    tempoCicloMs: obs.tempoCicloMs,
    latenciaExibicaoMs: obs.latenciaExibicaoMs,
    carrosRecebidos: 0,
    estadosIndividuaisValidos: 0,
    carrosMotor: 0,
    carrosFallback: 0,
    ocorrenciasFallbackAcumuladas: 0,
    carrosCoincidentes: 0,
    estadosInvalidos: 0,
    gapsIniciaisRegistrados: 0,
    gapsIniciaisIndisponiveis: 0,
    dispersaoGridMetros: 0,
    diferencaRelogiosS: obs.tempoMotorS - obs.provaEstimadaPeloRelogioS,
    carrosComTempoIndividual: 0,
    carrosSemTempoIndividual: 0,
    carros: [],
  }
  temPendente = true
}

let pendente: AmostraDiagnostico | null = null
let temPendente = false

/**
 * Classificação do relógio do motor (I04): avançando / parado / zerado /
 * indisponível / dessincronizado do frame.
 */
export function classificarRelogio(obs: ObservacaoDoRelogio): string {
  if (!Number.isFinite(obs.tempoMotorS)) return 'INDISPONIVEL'
  if (obs.tempoMotorS === 0) return 'ZERADO'
  if (!obs.playing) return 'PARADO'
  // H3: compara o relógio do motor com o TEMPO SIMULADO da seleção do frame
  // (a 2b renomeou o campo: `tempoDoFrameEsportivoS` deixou de existir em
  // `ObservacaoDoRelogio` e passou a ser `tempoSimuladoDaSelecaoFrameS`, já em
  // segundos do motor). Sem esta correção a classificação nunca daria
  // DESSINCRONIZADO_DO_FRAME — o campo não existe e a comparação era com NaN.
  if (
    Number.isFinite(obs.tempoSimuladoDaSelecaoFrameS) &&
    obs.tempoSimuladoDaSelecaoFrameS > 0 &&
    Math.abs(obs.tempoMotorS - obs.tempoSimuladoDaSelecaoFrameS) > 120
  ) {
    return 'DESSINCRONIZADO_DO_FRAME'
  }
  return 'AVANCANDO'
}

/** Converte para número finito ou `null` — nunca 0 por omissão. */
function numeroOuNulo(v: unknown): number | null {
  if (v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * Complementa a amostra pendente com a visão por carro.
 *
 * FONTES, por campo:
 *   - posição/fração renderizada/coordenadas/mecanismo → CircuitLiveMap;
 *   - gap esportivo atual → frame esportivo (mapa);
 *   - gap inicial → registro do grid (RaceLivePage);
 *   - tempos individuais → `posicaoEm` sobre a tabela do motor, por ID.
 *
 * A ASSOCIAÇÃO é SEMPRE por `driverId`. O índice da lista nunca identifica
 * ninguém — é só ordem de exibição.
 */
export function observarCarros(carros: CarroObservado[], resumo: ResumoDoFrame): void {
  if (!capturando || !temPendente || !pendente) return
  const agora = Date.now()
  if (agora - ultimoInstanteAmostraMs > intervaloMinimoMs * 2) return // amostra expirou

  const t = pendente.tempoMotorS
  let motor = 0
  let fallback = 0
  let validos = 0
  let invalidos = 0
  for (const c of carros) {
    if (c.mecanismo === 'MOTOR') motor++
    else fallback++
    if (numeroOuNulo(c.fracaoIndividual) !== null && (numeroOuNulo(c.distanciaAcumuladaM) ?? 0) > 0)
      validos++
    else invalidos++
    if (c.mecanismo === 'FALLBACK') {
      ocorrenciasFallbackPorCarro.set(
        c.driverId,
        (ocorrenciasFallbackPorCarro.get(c.driverId) ?? 0) + 1,
      )
      registrarEvento({
        tipo: 'ACIONAMENTO_FALLBACK',
        detalhe: `${c.driverId}: ${c.motivoFallback}`,
        tempoS: pendente.tempoMotorS,
      })
    }
  }

  // Dispersão por DISTÂNCIA ACUMULADA — nunca max−min de fração (H4).
  let minDist = Number.POSITIVE_INFINITY
  let maxDist = 0
  for (const c of carros) {
    const d = numeroOuNulo(c.distanciaAcumuladaM)
    if (d !== null && d > 0) {
      if (d < minDist) minDist = d
      if (d > maxDist) maxDist = d
    }
  }
  const dispersao = Number.isFinite(minDist) ? maxDist - minDist : 0

  let comTempo = 0
  let semTempo = 0
  let gapsRegistrados = 0
  let gapsIndisponiveis = 0

  const registros: RegistroPorCarro[] = carros.map((c) => {
    // --- gap inicial: registro do grid manda; o mapa não conhece o grid ---
    const doGrid = gridInicial.get(c.driverId) || null
    const gapInicial: GapInicialS = doGrid
      ? doGrid.gapInicialGridS
      : c.gapInicialGridS === null || c.gapInicialGridS === undefined
        ? null
        : numeroOuNulo(c.gapInicialGridS)
    const origemGap: OrigemGapInicial = doGrid
      ? doGrid.origem
      : gapInicial === null
        ? 'INDISPONIVEL'
        : origemDoGridAtual
    if (gapInicial === null) gapsIndisponiveis++
    else gapsRegistrados++

    // --- tempos individuais: derivados da MESMA tabela que posiciona ---
    const individual = tempoIndividualDe(c.driverId, t)
    if (individual.tempoDaVoltaS !== null) comTempo++
    else semTempo++

    // A fração calculada pelo motor; se a tabela não existe para este piloto,
    // usa a que veio do estado (que também nasceu do motor) — e diz isso.
    const fracaoDoEstado = numeroOuNulo(c.fracaoIndividual)
    const fracaoCalculada = individual.fracao !== null ? individual.fracao : fracaoDoEstado
    const fracaoRenderizada = numeroOuNulo(c.fracaoAposProcessamento)

    const gapEsportivo = numeroOuNulo(c.gapEsportivoAtualS)
    const distancia = numeroOuNulo(c.distanciaAcumuladaM)
    const coordenadaX = numeroOuNulo(c.coordenadaFinalX)
    const coordenadaY = numeroOuNulo(c.coordenadaFinalY)

    const progressaoVoltas =
      individual.volta !== null && fracaoCalculada !== null
        ? Math.max(0, individual.volta - 1 + fracaoCalculada)
        : null

    const origens: OrigensDoCarro = {
      tempoIndividualDaVoltaS: individual.tempoDaVoltaS !== null ? 'REAL' : 'INDISPONIVEL',
      tempoAcumuladoS: individual.tempoAcumuladoS !== null ? 'DERIVADO' : 'INDISPONIVEL',
      voltaIndividual: individual.volta !== null ? 'DERIVADO' : 'INDISPONIVEL',
      fracaoCalculada:
        individual.fracao !== null ? 'DERIVADO' : fracaoDoEstado !== null ? 'REAL' : 'INDISPONIVEL',
      fracaoRenderizada: fracaoRenderizada !== null ? 'REAL' : 'INDISPONIVEL',
      progressaoAcumuladaM: distancia !== null ? 'REAL' : 'INDISPONIVEL',
      progressaoAcumuladaVoltas: progressaoVoltas !== null ? 'DERIVADO' : 'INDISPONIVEL',
      gapEsportivoAtualS: gapEsportivo !== null ? 'REAL' : 'INDISPONIVEL',
      coordenadas: coordenadaX !== null && coordenadaY !== null ? 'REAL' : 'INDISPONIVEL',
    }

    return {
      driverId: c.driverId,
      equipe: c.equipe,
      posicaoLargada:
        doGrid && doGrid.posicaoLargada > 0 ? doGrid.posicaoLargada : c.posicaoLargada,
      posicaoEsportiva: numeroOuNulo(c.posicaoEsportiva),
      tempoIndividualDaVoltaS: individual.tempoDaVoltaS,
      tempoAcumuladoS: individual.tempoAcumuladoS,
      voltaIndividual: individual.volta,
      fracaoCalculada,
      fracaoRenderizada,
      progressaoAcumuladaM: distancia,
      progressaoAcumuladaVoltas: progressaoVoltas,
      origens,
      gapInicialGridS: gapInicial,
      gapInicialOrigem: origemGap,
      // H1: o acumulado soma APENAS lapTimeS — o gap inicial fica de fora.
      gapInicialParticipaDoCalculo: false,
      gapEsportivoAtualS: gapEsportivo,
      mecanismo: c.mecanismo,
      motivoFallback: c.motivoFallback,
      fracaoRecebidaDoMotor: numeroOuNulo(c.fracaoRecebidaDoMotor),
      fracaoAposProcessamento: fracaoRenderizada,
      coordenadaFinalX: coordenadaX,
      coordenadaFinalY: coordenadaY,
      origemDaPosicao: c.origemDaPosicao,
      naPista: c.naPista,
      nosBoxes: c.nosBoxes,
      distanciaAcumuladaM: distancia,
      velocidadeDerivadaMS: numeroOuNulo(c.velocidadeDerivadaMS),
      tempoVoltaIndividualS: individual.tempoDaVoltaS,
      diferencaCoordenadas: c.diferencaCoordenadas,
    }
  })

  pendente.carros = registros
  pendente.carrosRecebidos = resumo.carrosRecebidos
  pendente.estadosIndividuaisValidos = resumo.estadosIndividuaisValidos
  pendente.carrosMotor = motor
  pendente.carrosFallback = fallback
  pendente.ocorrenciasFallbackAcumuladas = ocorrenciasFallbackTotal()
  pendente.carrosCoincidentes = resumo.carrosCoincidentes
  pendente.estadosInvalidos = invalidos
  pendente.estadosIndividuaisValidos = Math.max(validos, resumo.estadosIndividuaisValidos)
  pendente.gapsIniciaisRegistrados = gapsRegistrados
  pendente.gapsIniciaisIndisponiveis = gapsIndisponiveis
  pendente.dispersaoGridMetros = dispersao
  pendente.carrosComTempoIndividual = comTempo
  pendente.carrosSemTempoIndividual = semTempo

  if (amostras.length >= LIMITE_MEMORIA_AMOSTRAS) amostras.shift()
  amostras.push(pendente)
  pendente = null
  temPendente = false
}

/** Atalho para RaceLivePage — coleta quando ativo, ZERO custo quando desligado. */
export function coletarSeAtivo(
  obs: ObservacaoDoRelogio,
  carros: CarroObservado[],
  resumo: ResumoDoFrame,
): void {
  if (!diagnosticoAtivo()) return
  observarRelogio(obs)
  observarCarros(carros, resumo)
}

/**
 * CICLO COMPLETO DE COLETA (o que RaceLivePage chama UMA vez por render de amostra):
 * 1. observarRelogio cria a amostra pendente (respeita 5–10 amostras/s);
 * 2. se o CircuitLiveMap já observou posições neste ciclo, completa a amostra;
 * 3. detecta transições de volta e de boxes (eventos) a partir da observação.
 * Desligado: uma comparação booleana e nada mais.
 */
export function coletarCicloSeAtivo(obs: ObservacaoDoRelogio): void {
  if (!diagnosticoAtivo()) return
  const mapaAntes = ultimaObservacaoDoMapa()
  observarRelogio(obs)
  if (mapaAntes) {
    // Transições de volta (pela fração visual — a mesma que o mapa usa)
    const voltaVisualAnterior = ultimaVoltaVisual
    const voltaVisualNova = Math.floor(obs.visualLapProgress)
    if (voltaVisualNova > voltaVisualAnterior) {
      ultimaVoltaVisual = voltaVisualNova
      registrarEvento({
        tipo: 'MUDANCA_DE_VOLTA',
        detalhe: `Volta visual: ${voltaVisualNova}`,
        tempoS: obs.tempoMotorS,
      })
    }
    // Transições de boxes por carro (entra/sai)
    for (const c of mapaAntes.carros) {
      const antes = ultimoNosBoxes.get(c.driverId)
      if (antes !== undefined && antes !== c.nosBoxes) {
        registrarEvento({
          tipo: c.nosBoxes ? 'ENTRADA_BOXES' : 'SAIDA_BOXES',
          detalhe: `${c.driverId} ${c.nosBoxes ? 'entrou nos' : 'saiu dos'} boxes`,
          tempoS: obs.tempoMotorS,
        })
      }
      ultimoNosBoxes.set(c.driverId, c.nosBoxes)
    }
    observarCarros(mapaAntes.carros, mapaAntes.resumo)
  }
}

let ultimaVoltaVisual = 0
const ultimoNosBoxes = new Map<string, boolean>()

/** Estado do relógio da última observação (para o painel mostrar sem esperar amostra). */
export function ultimoEstadoDoRelogio(): string {
  return ultimoEstadoRelogio
}

// ---------------------------------------------------------------------------
// 5. PONTE COM O CIRCUITLIVEMAP — última observação do renderizador
// ---------------------------------------------------------------------------

interface ObservacaoDoMapa {
  carros: CarroObservado[]
  resumo: ResumoDoFrame
  instanteMs: number
}

let ultimaObservacaoMapa: ObservacaoDoMapa | null = null

/**
 * Chamado pelo CircuitLiveMap, UMA vez por recompute de posições, só quando
 * o diagnóstico está ativo. Não altera nenhum cálculo de renderização.
 */
export function registrarObservacaoMapa(carros: CarroObservado[], resumo: ResumoDoFrame): void {
  if (!diagnosticoAtivo()) return
  ultimaObservacaoMapa = { carros, resumo, instanteMs: Date.now() }
}

/** Última observação do mapa (para RaceLivePage completar a amostra). */
export function ultimaObservacaoDoMapa(): ObservacaoDoMapa | null {
  return ultimaObservacaoMapa
}
