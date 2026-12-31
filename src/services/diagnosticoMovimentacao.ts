/**
 * DYN-00B (31/12/2026) — INSTRUMENTAÇÃO DE DIAGNÓSTICO DA MOVIMENTAÇÃO DOS CARROS.
 *
 * Baseado no relatório `docs/DYN-00A-auditoria-movimentacao.md` (v0.0.1062, 46a82f9).
 * Diagnóstico EXCLUSIVO — NÃO corrige H1/H2/H3/H4, NÃO altera física, tempos,
 * separação do grid, relógios, fallbacks, motores, traçados ou imagens.
 *
 * ── DYN-00B.2a (31/12/2026) — RELÓGIOS E GAP INICIAL ─────────────────────
 * 1. Os relógios e as DURAÇÕES REAIS da corrida passam a chegar ao serviço
 *    vindos da RaceLivePage: `tempoMotorS`, tempo gasto na seleção do frame
 *    esportivo, tempo gasto no cálculo das posições, tempo de exibição
 *    (do avanço do relógio até o quadro pintado), velocidade de reprodução,
 *    volta atual, estado de pausa, carros recebidos e estados individuais
 *    válidos. Nenhum relógio novo é criado: são os existentes, medidos.
 * 2. O GAP INICIAL do grid é registrado pela RaceLivePage — a fonte real é
 *    `startingGrid[].gapToLeaderS` (que vem de `gapToPoleS ?? gapToLeaderS`
 *    do grid homologado). Fica associado ao ID estável do piloto e distingue
 *    ZERO LEGÍTIMO (pole) de INDISPONÍVEL (`null`).
 *
 * REGRAS RÍGIDAS:
 *   - DESLIGADO por padrão. Acionável em runtime SEM rebuild (querystring `?diagmov=1`,
 *     tecla F10 na /corrida-ao-vivo ou `window.__apexDiagMov` no console).
 *   - Disponível SOMENTE em dev/preview (`import.meta.env.DEV` OU flag de build
 *     `VITE_APEX_DIAGNOSTICO`). Zero no build de produção padrão.
 *   - ZERO request ao servidor por frame. ZERO persistência no banco.
 *   - ZERO interferência no resultado esportivo: nenhum estado, tempo, posição,
 *     ordem ou relógio é escrito por este módulo. Toda coleta é LEITURA.
 *   - NENHUM log por frame quando desligado — o custo do caminho desligado é
 *     UMA comparação booleana por chamada de coleta.
 *
 * HIPÓTESES INSTRUMENTADAS (do relatório DYN-00A):
 *   H1 — descarte da separação inicial do grid: `acumularTempos` soma só
 *        `lapTimeS`; `gapToLeaderS` da largada NÃO entra no acumulado →
 *        22 carros saem do mesmo ponto. EVIDENCIADO, não corrigido: cada
 *        carro carrega `gapInicialGridS` e uma flag explícita
 *        `gapInicialParticipaDoCalculo` (sempre false neste código, pois o
 *        acumulado só soma tempos de volta).
 *   H2 — acionamento PERMANENTE do fallback legado `leaderFrac/gapFrac` em
 *        CircuitLiveMap (único caminho do PIT): contagem de MOTOR vs
 *        FALLBACK por carro + MOTIVO do acionamento do fallback.
 *   H3 — relógios incoerentes: `tempoMotorS` (relógio do motor, DYN-01) vs
 *        `visualLapProgress` (relógio de tela legado) vs `provaEstimadaPeloRelogioS`,
 *        agora com as durações medidas em cada etapa da cadeia.
 *        O relógio do motor é sinalizado: AVANCANDO / PARADO / ZERADO /
 *        INDISPONIVEL / DESSINCRONIZADO_DO_FRAME.
 *   H4 — deltas ~0,3%/volta pouco perceptíveis: distribuição de velocidades
 *        derivadas + dispersão do grid por DISTÂNCIA ACUMULADA (nunca
 *        max−min de fração, que distorce na passagem de linha).
 *
 * O painel de diagnóstico é `DiagnosticoMovimentacaoPanel` (src/components/race/).
 * Testes: `src/data/isolatedDyn00BTests.ts` (I01–I06).
 */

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

/** Linha de amostra: um instante observado de toda a cadeia. */
export interface AmostraDiagnostico {
  instanteMs: number
  /** Relógio do MOTOR em segundos (DYN-01) — o relógio real da corrida. */
  tempoMotorS: number
  visualLapProgress: number
  provaEstimadaPeloRelogioS: number
  voltasDoMotor: number
  /** DYN-00B.2a — volta atual de exibição (a mesma que o mapa recebe). */
  voltaAtual: number
  voltasTotais: number
  velocidadeReproducao: number
  /** DYN-00B.2a — estado de pausa do relógio de reprodução. */
  pausado: boolean
  relogioDoMotor: string
  tempoDoFrameEsportivoS: number
  /** DYN-00B.2a — ms gastos para SELECIONAR o frame esportivo (lapFrames[idx]). */
  tempoSelecaoFrameMs: number
  /** DYN-00B.2a — ms gastos para CALCULAR as posições (montarEstados). */
  tempoCalculoPosicoesMs: number
  /** DYN-00B.2a — ms do avanço do relógio até o quadro pintado (latência de exibição). */
  tempoExibicaoMs: number
  /** DYN-00B.2a — ms do ciclo completo observado pela RaceLivePage. */
  tempoCicloMs: number
  carrosRecebidos: number
  estadosIndividuaisValidos: number
  carrosMotor: number
  carrosFallback: number
  ocorrenciasFallbackAcumuladas: number
  carrosCoincidentes: number
  estadosInvalidos: number
  /** DYN-00B.2a — pilotos do grid com gap inicial REGISTRADO (de qualquer origem). */
  gapsIniciaisRegistrados: number
  /** DYN-00B.2a — pilotos do grid com gap inicial INDISPONÍVEL (null). */
  gapsIniciaisIndisponiveis: number
  dispersaoGridMetros: number
  diferencaRelogiosS: number
  carros: RegistroPorCarro[]
}

/**
 * GAP INICIAL DO GRID — DYN-00B.2a.
 *
 * `null` = informação INDISPONÍVEL (o grid não trouxe o campo, ou o piloto não
 * está no grid). `0` = ZERO LEGÍTIMO (o piloto largou na pole: gap ao líder 0).
 * São coisas diferentes e nunca são convertidas uma na outra.
 */
export type GapInicialS = number | null

/** De onde veio o gap inicial de um piloto. */
export type OrigemGapInicial = 'GRID_SPRINT' | 'GRID_OFICIAL' | 'GRID_SIMULADO' | 'INDISPONIVEL'

export interface RegistroPorCarro {
  driverId: string
  equipe: string
  posicaoLargada: number
  /** DYN-00B.2a — gap inicial do grid em segundos; null = indisponível. */
  gapInicialGridS: GapInicialS
  /** DYN-00B.2a — de onde veio esse gap inicial. */
  gapInicialOrigem: OrigemGapInicial
  /**
   * H1 — este gap inicial NÃO entra no cálculo da movimentação. O acumulado
   * (`acumularTempos`) soma apenas `lapTimeS`; `gapToLeaderS` da largada nunca
   * é somado. A flag existe para que isso seja MEDIDO, não suposto.
   */
  gapInicialParticipaDoCalculo: boolean
  gapEsportivoAtualS: number
  tempoVoltaIndividualS: number
  tempoAcumuladoS: number
  voltaIndividual: number
  fracaoIndividual: number
  distanciaAcumuladaM: number
  velocidadeDerivadaMS: number
  mecanismo: 'MOTOR' | 'FALLBACK'
  motivoFallback: string
  fracaoRecebidaDoMotor: number
  fracaoAposProcessamento: number
  coordenadaFinalX: number
  coordenadaFinalY: number
  origemDaPosicao: 'ESTADO_MOTOR' | 'LEADER_FRAC_GAP_FRAC' | 'BOX' | 'SEM_ESTADO'
  diferencaCoordenadas: number
  naPista: boolean
  nosBoxes: boolean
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
// 3. EXPORTAÇÃO — JSON ou CSV, analisável fora do app
// ---------------------------------------------------------------------------

export function exportarJson(): string {
  const contagem = contagemGapsIniciais()
  return JSON.stringify(
    {
      modulo: 'DYN-00B — diagnosticoMovimentacao (DYN-00B.2a)',
      versao: '0.0.2',
      capturadoEm: new Date().toISOString(),
      amostragemPorSegundo: Math.round(1000 / intervaloMinimoMs),
      totalAmostras: amostras.length,
      totalEventos: eventos.length,
      ocorrenciasFallbackTotais: ocorrenciasFallbackTotal(),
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
  keyof RegistroPorCarro | 'instanteMs' | 'tempoMotorS' | 'visualLapProgress' | 'voltaAtual'
> = [
  'instanteMs',
  'tempoMotorS',
  'visualLapProgress',
  'voltaAtual',
  'driverId',
  'equipe',
  'posicaoLargada',
  'gapInicialGridS',
  'gapInicialOrigem',
  'gapInicialParticipaDoCalculo',
  'gapEsportivoAtualS',
  'tempoVoltaIndividualS',
  'tempoAcumuladoS',
  'voltaIndividual',
  'fracaoIndividual',
  'distanciaAcumuladaM',
  'velocidadeDerivadaMS',
  'mecanismo',
  'motivoFallback',
  'fracaoRecebidaDoMotor',
  'fracaoAposProcessamento',
  'coordenadaFinalX',
  'coordenadaFinalY',
  'origemDaPosicao',
  'diferencaCoordenadas',
  'naPista',
  'nosBoxes',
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
  tempoDoFrameEsportivoS: number
  velocidadeReproducao: number
  playing: boolean
  voltasDoMotor: number
  /** DYN-00B.2a — volta atual exibida (a mesma que o mapa recebe). */
  voltaAtual: number
  /** DYN-00B.2a — voltas totais da prova. */
  voltasTotais: number
  /** DYN-00B.2a — ms para selecionar o frame esportivo. */
  tempoSelecaoFrameMs: number
  /** DYN-00B.2a — ms para calcular as posições. */
  tempoCalculoPosicoesMs: number
  /** DYN-00B.2a — ms do avanço do relógio até o quadro pintado. */
  tempoExibicaoMs: number
  /** DYN-00B.2a — ms do ciclo de coleta observado. */
  tempoCicloMs: number
}

export interface CarroObservado {
  driverId: string
  equipe: string
  posicaoLargada: number
  /** Pode vir nulo do mapa (ele não tem o grid); a RaceLivePage complementa. */
  gapInicialGridS: GapInicialS
  gapEsportivoAtualS: number
  tempoVoltaIndividualS: number
  tempoAcumuladoS: number
  voltaIndividual: number
  fracaoIndividual: number
  distanciaAcumuladaM: number
  velocidadeDerivadaMS: number
  /** MOTOR: posicionado pelo estado do tempo do motor. FALLBACK: leaderFrac/gapFrac. */
  mecanismo: 'MOTOR' | 'FALLBACK'
  motivoFallback: string
  fracaoRecebidaDoMotor: number
  fracaoAposProcessamento: number
  coordenadaFinalX: number
  coordenadaFinalY: number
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

  // Amostra será completada por observarCarros() (RaceLivePage chama os dois em sequência).
  pendente = {
    instanteMs: agora,
    tempoMotorS: obs.tempoMotorS,
    visualLapProgress: obs.visualLapProgress,
    provaEstimadaPeloRelogioS: obs.provaEstimadaPeloRelogioS,
    voltasDoMotor: obs.voltasDoMotor,
    voltaAtual: obs.voltaAtual,
    voltasTotais: obs.voltasTotais,
    velocidadeReproducao: obs.velocidadeReproducao,
    pausado: !obs.playing,
    relogioDoMotor: relogio,
    tempoDoFrameEsportivoS: obs.tempoDoFrameEsportivoS,
    tempoSelecaoFrameMs: obs.tempoSelecaoFrameMs,
    tempoCalculoPosicoesMs: obs.tempoCalculoPosicoesMs,
    tempoExibicaoMs: obs.tempoExibicaoMs,
    tempoCicloMs: obs.tempoCicloMs,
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
  if (
    Number.isFinite(obs.tempoDoFrameEsportivoS) &&
    obs.tempoDoFrameEsportivoS > 0 &&
    Math.abs(obs.tempoMotorS - obs.tempoDoFrameEsportivoS) > 120
  ) {
    return 'DESSINCRONIZADO_DO_FRAME'
  }
  return 'AVANCANDO'
}

/**
 * Complementa a amostra pendente com a visão por carro (CircuitLiveMap).
 *
 * O gap inicial vem do REGISTRO do grid feito pela RaceLivePage (fonte real),
 * nunca do mapa — o mapa não conhece o grid. Quando o piloto não está no
 * registro, o valor é `null` (indisponível), jamais 0.
 */
export function observarCarros(carros: CarroObservado[], resumo: ResumoDoFrame): void {
  if (!capturando || !temPendente || !pendente) return
  const agora = Date.now()
  if (agora - ultimoInstanteAmostraMs > intervaloMinimoMs * 2) return // amostra expirou

  let motor = 0
  let fallback = 0
  let validos = 0
  let invalidos = 0
  for (const c of carros) {
    if (c.mecanismo === 'MOTOR') motor++
    else fallback++
    if (Number.isFinite(c.fracaoIndividual) && c.distanciaAcumuladaM > 0) validos++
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
    if (c.distanciaAcumuladaM > 0) {
      if (c.distanciaAcumuladaM < minDist) minDist = c.distanciaAcumuladaM
      if (c.distanciaAcumuladaM > maxDist) maxDist = c.distanciaAcumuladaM
    }
  }
  const dispersao = Number.isFinite(minDist) ? maxDist - minDist : 0

  // GAP INICIAL: o registro do grid manda; o que o mapa mandou é só reserva.
  const registrados = new Set<string>()
  let indisponiveis = 0
  const comGap = carros.map((c) => {
    const doGrid = gridInicial.get(c.driverId) || null
    const valor =
      doGrid !== null
        ? doGrid.gapInicialGridS
        : c.gapInicialGridS === null || c.gapInicialGridS === undefined
          ? null
          : Number.isFinite(c.gapInicialGridS)
            ? Number(c.gapInicialGridS)
            : null
    const origem: OrigemGapInicial = doGrid
      ? doGrid.origem
      : valor === null
        ? 'INDISPONIVEL'
        : origemDoGridAtual
    if (valor === null) indisponiveis++
    else registrados.add(c.driverId)
    return {
      ...c,
      posicaoLargada:
        doGrid && doGrid.posicaoLargada > 0 ? doGrid.posicaoLargada : c.posicaoLargada,
      gapInicialGridS: valor,
      gapInicialOrigem: origem,
      // H1: o acumulado soma APENAS lapTimeS — o gap inicial fica de fora.
      gapInicialParticipaDoCalculo: false,
    }
  })

  pendente.carros = comGap
  pendente.carrosRecebidos = resumo.carrosRecebidos
  pendente.estadosIndividuaisValidos = resumo.estadosIndividuaisValidos
  pendente.carrosMotor = motor
  pendente.carrosFallback = fallback
  pendente.ocorrenciasFallbackAcumuladas = ocorrenciasFallbackTotal()
  pendente.carrosCoincidentes = resumo.carrosCoincidentes
  pendente.estadosInvalidos = invalidos
  pendente.estadosIndividuaisValidos = Math.max(validos, resumo.estadosIndividuaisValidos)
  pendente.gapsIniciaisRegistrados = registrados.size
  pendente.gapsIniciaisIndisponiveis = indisponiveis
  pendente.dispersaoGridMetros = dispersao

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
