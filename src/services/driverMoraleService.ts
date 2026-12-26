// src/services/driverMoraleService.ts
// DRIVER-MORALE-01 (15/11/2026)
//
// POR QUE ESTE SERVIÇO EXISTE
// ---------------------------
// O dono pediu: "tenho que poder ver a moral dos meus pilotos pra saber se
// querem continuar ou não".
//
// Medido antes de escrever: NÃO existia moral individual. O jogo tinha só
// `career_state.team_morale` (75), um número da EQUIPE que sobe e desce com
// instalações — não diz nada sobre um piloto querer renovar.
//
// DESIGN: moral é CALCULADA, não sorteada. Cada ponto vem de um fato que o jogo
// já registra, e a tela mostra a decomposição — o dono precisa saber POR QUE o
// piloto está insatisfeito, não só que está.
//
// Fatores (todos medidos no dado real):
//   DESEMPENHO   posição no campeonato vs. força do carro
//   FORMA        pontos nas últimas 5 etapas
//   SALARIO      quanto ganha frente à mediana do grid
//   CONTRATO     tempo de casa: último ano aumenta a ansiedade
//   COCKPIT      titular corre; reserva ocioso fica insatisfeito
//   EQUIPE       team_morale do career_state
//
// Faixas de intenção (a leitura que o dono quer):
//   >= 70  RENOVAR      quer continuar, renova sem drama
//   >= 50  NEGOCIAR    quer continuar, mas vai pedir mais
//   >= 30  DUVIDA       ouve propostas; pode testar o mercado
//   <  30  SAIR         quer sair; renovar exige muito dinheiro

import { type CareerRecord } from '@/services/career'

export type MoraleIntent = 'RENOVAR' | 'NEGOCIAR' | 'DUVIDA' | 'SAIR'

export interface MoraleFactor {
  key: 'DESEMPENHO' | 'FORMA' | 'SALARIO' | 'CONTRATO' | 'COCKPIT' | 'EQUIPE'
  label: string
  /** Contribuição em pontos (pode ser negativa). */
  delta: number
  detail: string
}

export interface DriverMorale {
  driverId: string
  driverName: string
  teamId: string
  teamName: string
  role: string
  /** 0 a 100. */
  morale: number
  intent: MoraleIntent
  /** Explicação curta para exibir. */
  headline: string
  factors: MoraleFactor[]
}

export interface MoraleInputDriver {
  driverId: string
  driverName?: string
  teamId: string
  role?: string
  points?: number
  wins?: number
  podiums?: number
  /** Força do carro da equipe (0-100) — usa o `powerFactor` congelado. */
  carStrength?: number
  salaryAnnual?: number
  endSeason?: number
  startSeason?: number
  /** Ordem no campeonato de pilotos (1 = líder). */
  championshipPosition?: number
  /**
   * Força real da equipe medida pela POSIÇÃO no campeonato de construtores.
   * Medido em 15/11: `powerFactor` é 100 para 9 das 11 equipes, então ele não
   * serve para diferenciar perspectiva de carro. A posição no campeonato serve.
   */
  constructorPosition?: number
  /** Total de equipes no campeonato. */
  constructorCount?: number
  /** Pontos somados nas últimas 5 etapas (0 se desconhecido). */
  recentPoints?: number
}

const clamp = (v: number, min = 0, max = 100) => Math.max(min, Math.min(max, v))

export function intentFromMorale(morale: number): MoraleIntent {
  if (morale >= 70) return 'RENOVAR'
  if (morale >= 50) return 'NEGOCIAR'
  if (morale >= 30) return 'DUVIDA'
  return 'SAIR'
}

export function intentLabel(intent: MoraleIntent): string {
  switch (intent) {
    case 'RENOVAR':
      return 'Quer renovar'
    case 'NEGOCIAR':
      return 'Quer renovar, mas vai pedir mais'
    case 'DUVIDA':
      return 'Em dúvida — ouve propostas'
    default:
      return 'Quer sair'
  }
}

/**
 * Calcula a moral de um piloto.
 *
 * A base é 50 (neutro). Cada fator soma ou subtrai e o resultado é travado em
 * 0..100. A soma dos `delta` explica o número — é isso que a tela mostra.
 */
export function computeDriverMorale(params: {
  driver: MoraleInputDriver
  seasonYear: number
  teamMorale?: number
  /** Mediana de salário dos titulares do grid, para comparar. */
  salaryMedian?: number
  /** Total de pilotos no campeonato (para ler a posição). */
  fieldSize?: number
  /**
   * REL-01 (25/12/2026) — FATOR DE RELACIONAMENTO.
   *
   * "Integre conflitos persistentes ao driverMoraleService por um fator
   *  explícito, limitado e rastreável, sem sobrescrever a fórmula atual."
   *
   * Entra como MAIS UM FATOR na decomposição (aparece na tela como qualquer
   * outro), nunca como override. Já vem calculado e LIMITADO a ±6 por
   * `moraleFactorFromRelations`, que é quem decide a partir das relações.
   *
   * Por que aqui e não dentro do serviço de relação: `driverMoraleService` é a
   * fonte canônica de moral e não pode importar o serviço de relação sem criar
   * ciclo (relação também precisa de moral). Quem monta o board calcula o fator
   * e passa. Ausente = fórmula idêntica à homologada.
   */
  relationFactor?: { delta: number; detail: string } | null
}): DriverMorale {
  const { driver, seasonYear, teamMorale, salaryMedian, fieldSize } = params
  const factors: MoraleFactor[] = []
  let morale = 50

  // ---------- DESEMPENHO: posição vs. força do carro ----------
  const pos = driver.championshipPosition || 0
  const total = fieldSize && fieldSize > 0 ? fieldSize : 22
  const carStrength = driver.carStrength ?? 75
  if (pos > 0) {
    // Esperado: carro de força S deveria terminar por volta de (1 - S/100) da
    // tabela. Ex.: carro de 90 deveria estar entre os ~3 primeiros.
    const posEsperada = Math.max(1, Math.round(((100 - carStrength) / 100) * total) || 1)
    const diferenca = posEsperada - pos // positivo = está melhor que o carro
    const delta = clamp(diferenca * 2.5, -18, 18)
    morale += delta
    factors.push({
      key: 'DESEMPENHO',
      label: 'Desempenho',
      delta: Math.round(delta),
      detail:
        diferenca >= 0
          ? `${pos}º no campeonato — acima do que o carro entrega (esperado ~${posEsperada}º)`
          : `${pos}º no campeonato — abaixo do que o carro entrega (esperado ~${posEsperada}º)`,
    })
  }

  // ---------- FORMA: pontos nas últimas 5 etapas ----------
  if (typeof driver.recentPoints === 'number') {
    // 25 pts/etapa é vitória. 5 etapas = 125. Cada 25 pts ~ +3 de moral.
    const delta = clamp((driver.recentPoints / 125) * 12 - 4, -10, 12)
    morale += delta
    factors.push({
      key: 'FORMA',
      label: 'Forma recente',
      delta: Math.round(delta),
      detail: `${driver.recentPoints} pts nas últimas 5 etapas`,
    })
  }

  // ---------- SALÁRIO: frente à mediana do grid ----------
  const sal = Number(driver.salaryAnnual) || 0
  if (sal > 0 && salaryMedian && salaryMedian > 0) {
    const razao = sal / salaryMedian
    // 1.0 = mediana (neutro). 2x = muito bem pago (+8). 0.5x = mal pago (-10).
    const delta = clamp(Math.log2(razao) * 9, -12, 10)
    morale += delta
    factors.push({
      key: 'SALARIO',
      label: 'Salário',
      delta: Math.round(delta),
      detail:
        razao >= 1.15
          ? `Acima da mediana do grid (${razao.toFixed(1)}x)`
          : razao <= 0.85
            ? `Abaixo da mediana do grid (${razao.toFixed(1)}x)`
            : 'Na média do grid',
    })
  }

  // ---------- CONTRATO: último ano gera ansiedade ----------
  const fim = Number(driver.endSeason) || 0
  if (fim > 0) {
    const anosRestantes = fim - seasonYear + 1
    if (anosRestantes <= 1) {
      morale -= 4
      factors.push({
        key: 'CONTRATO',
        label: 'Contrato',
        delta: -4,
        detail: 'Último ano de contrato — precisa resolver o futuro',
      })
    } else if (anosRestantes >= 3) {
      morale += 5
      factors.push({
        key: 'CONTRATO',
        label: 'Contrato',
        delta: 5,
        detail: `Contrato longo (até ${fim}) — futuro garantido`,
      })
    } else {
      factors.push({
        key: 'CONTRATO',
        label: 'Contrato',
        delta: 0,
        detail: `Contrato até ${fim}`,
      })
    }
  }

  // ---------- COCKPIT: reserva ocioso fica insatisfeito ----------
  //
  // CALIBRAÇÃO (medida em 15/11): com −12 fixo, TODOS os 11 reservas do grid
  // caíam em SAIR com moral 27 — o fator dominava e apagava qualquer diferença
  // entre eles. Um reserva de equipe grande, bem pago e com contrato longo não
  // é o mesmo caso de um reserva sem perspectivas.
  //
  // Agora a insatisfação é REALISTA mas modulada: base −7, e o desconto cresce
  // quando ele está no último ano (quer uma definição) e diminui quando o
  // contrato é longo (tem tempo para chegar ao cockpit).
  if (String(driver.role || '').toUpperCase() === 'RESERVE') {
    const fimRes = Number(driver.endSeason) || 0
    const anosRes = fimRes > 0 ? fimRes - seasonYear + 1 : 2
    const extraUltimoAno = anosRes <= 1 ? -3 : 0
    const alivioContratoLongo = anosRes >= 3 ? 2 : 0
    const delta = -7 + extraUltimoAno + alivioContratoLongo
    morale += delta
    factors.push({
      key: 'COCKPIT',
      label: 'Cockpit',
      delta,
      detail:
        anosRes <= 1
          ? 'Reserva no último ano: quer definição ou um carro'
          : 'Reserva: quer correr, não só treinar',
    })
  } else if (
    String(driver.role || '')
      .toUpperCase()
      .startsWith('PRIMARY')
  ) {
    morale += 4
    factors.push({
      key: 'COCKPIT',
      label: 'Cockpit',
      delta: 4,
      detail: 'Titular: está no carro',
    })
  }

  // ---------- EQUIPE: moral coletiva ----------
  if (typeof teamMorale === 'number' && teamMorale > 0) {
    const delta = clamp((teamMorale - 60) / 5, -8, 8)
    morale += delta
    factors.push({
      key: 'EQUIPE',
      label: 'Clima na equipe',
      delta: Math.round(delta),
      detail: `Moral da equipe em ${Math.round(teamMorale)}%`,
    })
  }

  // ---------- PROJEÇÃO: o carro que ele tem hoje ----------
  // Medido em 15/11: os 11 reservas do grid ganham exatamente US$ 3,4M — o
  // fator salário não os distingue. O que realmente separa um reserva da Red
  // Bull de um da Toyota é a qualidade do carro que ele pode vir a herdar.
  // Reserva de equipe forte tem perspectiva; de equipe fraca, não.
  if (String(driver.role || '').toUpperCase() === 'RESERVE') {
    // Perspectiva = qualidade REAL da equipe hoje. Usa a posição no campeonato
    // de construtores quando disponível (é o que diferencia de fato); cai no
    // powerFactor só como reserva.
    const posConc = Number(driver.constructorPosition) || 0
    const totalConc = Number(driver.constructorCount) || 11
    let delta: number
    let detail: string
    if (posConc > 0) {
      // 1ª equipe = +8; última = -8; meio = 0.
      const metade = (totalConc + 1) / 2
      delta = clamp(((metade - posConc) / metade) * 8, -8, 8)
      detail =
        delta >= 2
          ? `${posConc}ª equipe no campeonato — vale esperar pelo cockpit`
          : delta <= -2
            ? `${posConc}ª equipe no campeonato — pouca perspectiva de subir`
            : `${posConc}ª equipe no campeonato — perspectiva neutra`
    } else {
      delta = clamp((carStrength - 75) / 3, -8, 8)
      detail =
        delta >= 2
          ? `Equipe forte — vale esperar pelo cockpit`
          : delta <= -2
            ? `Equipe fraca — pouca perspectiva de subir`
            : 'Perspectiva neutra na equipe'
    }
    morale += delta
    factors.push({
      key: 'EQUIPE',
      label: 'Projeção de carro',
      delta: Math.round(delta),
      detail,
    })
  }

  // ---------- RELAÇÃO COM O COMPANHEIRO (REL-01) ----------
  // Entra por último, como fator nomeado, para a tela poder explicar. O valor já
  // vem limitado a ±6 de quem calcula.
  if (params.relationFactor && params.relationFactor.delta !== 0) {
    const deltaRel = clamp(params.relationFactor.delta, -6, 6)
    morale += deltaRel
    factors.push({
      key: 'EQUIPE',
      label: 'Convivência com o companheiro',
      delta: Math.round(deltaRel),
      detail: params.relationFactor.detail,
    })
  }

  const final = Math.round(clamp(morale))
  const intent = intentFromMorale(final)
  return {
    driverId: driver.driverId,
    driverName: driver.driverName || driver.driverId,
    teamId: driver.teamId,
    teamName: '',
    role: String(driver.role || ''),
    morale: final,
    intent,
    headline: intentLabel(intent),
    factors,
  }
}

/** Mediana dos salários (ignora zeros), para a comparação do fator SALARIO. */
export function salaryMedianOf(salaries: number[]): number {
  const validos = salaries.filter((s) => Number(s) > 0).sort((a, b) => a - b)
  if (validos.length === 0) return 0
  const meio = Math.floor(validos.length / 2)
  return validos.length % 2 === 0 ? (validos[meio - 1] + validos[meio]) / 2 : validos[meio]
}

/**
 * Monta a moral de todos os pilotos de uma equipe (ou do grid inteiro).
 *
 * Recebe as listas já carregadas: contratos ACTIVE, standings da temporada e o
 * `team_morale` do career_state. Sem I/O — permite testar.
 */
export function computeMoraleBoard(params: {
  career: CareerRecord
  seasonYear: number
  teamMorale?: number
  contracts: Array<{
    driver_id: string
    team_id: string
    role?: string
    salary_annual?: number
    end_season?: number
    start_season?: number
  }>
  standings?: Array<{ driverId: string; driverName?: string; points?: number; teamId?: string }>
  /** Pontos das últimas 5 etapas por piloto, quando conhecido. */
  recentPointsByDriver?: Record<string, number>
  /** Filtra por equipe; sem filtro devolve o grid inteiro. */
  teamId?: string
  /**
   * REL-01: de quem é a pior relação interna, por equipe.
   * Chave: teamId · Valor: RelationMoraleFactor do par mais hostil da equipe.
   * Ausente = moral exatamente como antes do REL-01.
   */
  relationFactorByTeam?: Record<string, { delta: number; detail: string } | null>
}): DriverMorale[] {
  const { career, seasonYear, teamMorale, contracts, standings } = params
  const tabela = standings || []
  const posicaoPorPiloto = new Map<string, number>()
  const pontosPorPiloto = new Map<string, number>()
  tabela
    .slice()
    .sort((a, b) => (Number(b.points) || 0) - (Number(a.points) || 0))
    .forEach((linha, idx) => {
      posicaoPorPiloto.set(linha.driverId, idx + 1)
      pontosPorPiloto.set(linha.driverId, Number(linha.points) || 0)
    })

  // Posição no campeonato de CONSTRUTORES: soma dos pontos por equipe. É o
  // sinal real de força que o dado tem (o powerFactor é 100 para 9 de 11).
  const pontosPorEquipe = new Map<string, number>()
  for (const linha of tabela) {
    const t = String(linha.teamId || '')
    if (!t) continue
    pontosPorEquipe.set(t, (pontosPorEquipe.get(t) || 0) + (Number(linha.points) || 0))
  }
  const construtoresOrdenados = Array.from(pontosPorEquipe.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([teamId]) => teamId)
  const posConstrutor = new Map<string, number>()
  construtoresOrdenados.forEach((t, idx) => posConstrutor.set(t, idx + 1))

  const median = salaryMedianOf(contracts.map((c) => Number(c.salary_annual) || 0))
  const forcaPorEquipe = new Map<string, number>()
  for (const tc of (career.teams_config_frozen || []) as Array<{
    teamId?: string
    powerFactor?: number
  }>) {
    if (tc.teamId) forcaPorEquipe.set(String(tc.teamId), Number(tc.powerFactor) || 75)
  }

  const filtrados = params.teamId ? contracts.filter((c) => c.team_id === params.teamId) : contracts

  return filtrados.map((c) => {
    const moral = computeDriverMorale({
      driver: {
        driverId: c.driver_id,
        driverName: tabela.find((s) => s.driverId === c.driver_id)?.driverName,
        teamId: c.team_id,
        role: c.role,
        salaryAnnual: Number(c.salary_annual) || 0,
        endSeason: Number(c.end_season) || 0,
        startSeason: Number(c.start_season) || 0,
        carStrength: forcaPorEquipe.get(c.team_id) ?? 75,
        championshipPosition: posicaoPorPiloto.get(c.driver_id) || 0,
        constructorPosition: posConstrutor.get(c.team_id) || 0,
        constructorCount: construtoresOrdenados.length || 11,
        points: pontosPorPiloto.get(c.driver_id) || 0,
        recentPoints: params.recentPointsByDriver?.[c.driver_id],
      },
      seasonYear,
      teamMorale,
      salaryMedian: median,
      fieldSize: tabela.length || 22,
      relationFactor: params.relationFactorByTeam ? params.relationFactorByTeam[c.team_id] : null,
    })
    // Correção do crash "Cannot read properties of undefined (reading 'morale')"
    // na página /equipe/pilotos: o callback do .map acima tinha corpo em bloco
    // sem `return`, então o board saía preenchido com `undefined` e o render
    // quebrava ao ler `m.morale`.
    return moral
  })
}

export const driverMoraleService = {
  computeDriverMorale,
  computeMoraleBoard,
  intentFromMorale,
  intentLabel,
  salaryMedianOf,
}
