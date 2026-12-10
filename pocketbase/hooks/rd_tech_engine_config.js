// pocketbase/hooks/rd_tech_engine_config.js
// APEX 2.01 — M2: CONFIGURAÇÃO CENTRALIZADA E VERSIONÁVEL DO MOTOR TECNOLÓGICO.
//
// POR QUE ESTE ARQUIVO EXISTE: os parâmetros do motor (custo, duração, pontos
// por resultado, probabilidades, multiplicadores) estavam espalhados em
// constantes dentro dos callbacks do `rd_pipeline.js` e em `rdConfig.ts` do
// frontend. Isso torna calibração impossível sem alterar código, e permite que
// front e back divirjam.
//
// AQUI os parâmetros vivem em UM objeto versionado, lido SEMPRE pelo servidor.
// O cliente nunca fornece custo, prazo ou pontos.
//
// CONFIG_VERSION é gravado em cada projeto no momento da criação: a pesquisa é
// resolvida com os parâmetros VIGENTES NA CRIAÇÃO, não com os de hoje. Sem isso,
// recalibrar o balanceamento alteraria projetos em andamento — ganho retroativo.
//
// ESTES VALORES SÃO REFERÊNCIA EXPERIMENTAL DE DESENVOLVIMENTO (definidos pelo
// proprietário em 10/12/2026). Não são homologação esportiva definitiva e ainda
// serão recalibrados. Ficam configuráveis justamente por isso.
//
// ESTRUTURA (tiers de desenvolvimento):
//   T1 pontual     US$ 2M   2 GPs   limitado 0,5 / normal 1,5 / excepcional 2,0
//   T2 estrutural  US$ 5M   4 GPs   limitado 0,9 / normal 3,4 / excepcional 4,6
//   T3 grande      US$ 9M   6 GPs   limitado 1,5 / normal 5,5 / excepcional 7,5
//
// INTENÇÃO DE BALANCEAMENTO (verificada no selftest):
//   - eficiência financeira (pontos por milhão) CAI do menor para o maior:
//     T1 0,75 · T2 0,68 · T3 0,61 (com Normal). Projeto pequeno rende mais por
//     dólar, que é a regra pedida.
//   - produtividade tecnológica por GP (pontos por GP) SOBE:
//     T1 0,75 · T2 0,85 · T3 0,92. Projeto grande rende mais por corrida.
//   - NÃO há multiplicador genérico de duração: o prazo já está incorporado ao
//     tier (a missão proíbe aplicar os dois).
//
// JSVM: declaração de FUNÇÃO de topo é visível no arquivo; o objeto de módulo
// fica DENTRO da função e é reconstruído por quem chama (o mesmo padrão
// homologado de buildIndustrialCycleCore). Nenhum `const` de topo.

function buildRdTechEngineConfig() {
  // -------------------------------------------------------------- versão
  const CONFIG_VERSION = 1

  // -------------------------------------------------------------- tiers
  const TIERS = {
    T1: {
      id: 'T1',
      label: 'Evolução pontual',
      cost: 2000000,
      rounds: 2,
      points: { LIMITED: 0.5, NORMAL: 1.5, EXCEPTIONAL: 2.0 },
    },
    T2: {
      id: 'T2',
      label: 'Evolução estrutural',
      cost: 5000000,
      rounds: 4,
      points: { LIMITED: 0.9, NORMAL: 3.4, EXCEPTIONAL: 4.6 },
    },
    T3: {
      id: 'T3',
      label: 'Grande evolução',
      cost: 9000000,
      rounds: 6,
      points: { LIMITED: 1.5, NORMAL: 5.5, EXCEPTIONAL: 7.5 },
    },
  }

  // --------------------------------------------------------- estratégias
  // Probabilidades ABSOLUTAS de referência para instalações nível máximo.
  // Somam 100% em cada estratégia (verificado no selftest).
  const STRATEGIES = {
    CONSERVADORA: {
      // excepcional 20 · normal 75 · limitado 5 · erro 0 · fracasso 0
      EXCEPTIONAL: 0.2,
      NORMAL: 0.75,
      LIMITED: 0.05,
      CONCEPT_ERROR: 0.0,
      FAILURE: 0.0,
      // multiplicadores de ganho POR RESULTADO (não há outro multiplicador)
      mult: { EXCEPTIONAL: 0.9, NORMAL: 0.85, LIMITED: 1.0 },
    },
    EQUILIBRADA: {
      // excepcional 25 · normal 65 · limitado 5 · erro 0 · fracasso 5
      EXCEPTIONAL: 0.25,
      NORMAL: 0.65,
      LIMITED: 0.05,
      CONCEPT_ERROR: 0.0,
      FAILURE: 0.05,
      mult: { EXCEPTIONAL: 1.0, NORMAL: 1.0, LIMITED: 1.0 },
    },
    AGRESSIVA: {
      // excepcional 35 · normal 40 · limitado 10 · erro 5 · fracasso 10
      EXCEPTIONAL: 0.35,
      NORMAL: 0.4,
      LIMITED: 0.1,
      CONCEPT_ERROR: 0.05,
      FAILURE: 0.1,
      mult: { EXCEPTIONAL: 1.5, NORMAL: 1.0, LIMITED: 1.0 },
    },
  }

  // ------------------------------------------------- referências de ganho
  // Ganhos médios brutos esperados (§3.2 da missão), antes de Q, M e R:
  //   T1 1,34125 / 1,50    / 1,70
  //   T2 3,0405  / 3,405   / 3,865
  //   T3 4,93125 / 5,525   / 6,2875
  // Servem de CONTRATO de teste: o cálculo real precisa reproduzi-los.
  const EXPECTED_MEANS = {
    T1: { CONSERVADORA: 1.34125, EQUILIBRADA: 1.5, AGRESSIVA: 1.7 },
    T2: { CONSERVADORA: 3.0405, EQUILIBRADA: 3.405, AGRESSIVA: 3.865 },
    T3: { CONSERVADORA: 4.93125, EQUILIBRADA: 5.525, AGRESSIVA: 6.2875 },
  }

  // -------------------------------------------------------- infraestrutura
  const FACILITY = {
    // F = média dos níveis relevantes / 5
    maxLevel: 5,
    // Q = base + span × F   →  0,7 + 0,3 × F
    qBase: 0.7,
    qSpan: 0.3,
    // acréscimo ABSOLUTO de fracasso por déficit de instalação: 0,10 × (1 − F)
    failurePenaltyMax: 0.1,
  }

  // ----------------------------------------------------------------- gestor
  const MANAGER = {
    // M = 1 + 0,008 × modificador de desenvolvimento do arquétipo
    slope: 0.008,
  }

  // ---------------------------------------------- retornos decrescentes
  const DIMINISHING = {
    floor: 0.15, // nunca abaixo de 15% do ganho
    knee: 60, // a partir daqui o retorno cai
    range: 39, // 99 − 60
    minAttribute: 0,
    maxAttribute: 99,
  }

  // ------------------------------------------------------------ precisão
  // arredondamento de pontos: 3 casas (o suficiente para 1,34125 aparecer)
  const POINTS_DECIMALS = 3

  function tier(id) {
    const t = TIERS[String(id || '').toUpperCase()]
    return t || null
  }
  function strategy(id) {
    const s = STRATEGIES[String(id || '').toUpperCase()]
    return s || null
  }
  function tierIds() {
    return Object.keys(TIERS)
  }
  function strategyIds() {
    return Object.keys(STRATEGIES)
  }

  // Soma da distribuição de uma estratégia (deve ser exatamente 1).
  function probabilitySum(strategyId) {
    const s = strategy(strategyId)
    if (!s) return null
    return s.EXCEPTIONAL + s.NORMAL + s.LIMITED + s.CONCEPT_ERROR + s.FAILURE
  }

  // Ganho médio BRUTO de uma estratégia num tier (sem Q, M nem R): reproduz a
  // referência da missão. Exclui erro de conceito e fracasso (considerados
  // SIMÉTRICOS no cálculo bruto, conforme a nota do proprietário).
  function rawExpectedMean(tierId, strategyId) {
    const t = tier(tierId)
    const s = strategy(strategyId)
    if (!t || !s) return null
    const positive =
      s.EXCEPTIONAL * t.points.EXCEPTIONAL * s.mult.EXCEPTIONAL +
      s.NORMAL * t.points.NORMAL * s.mult.NORMAL +
      s.LIMITED * t.points.LIMITED * s.mult.LIMITED
    return positive
  }

  return {
    CONFIG_VERSION: CONFIG_VERSION,
    TIERS: TIERS,
    STRATEGIES: STRATEGIES,
    EXPECTED_MEANS: EXPECTED_MEANS,
    FACILITY: FACILITY,
    MANAGER: MANAGER,
    DIMINISHING: DIMINISHING,
    POINTS_DECIMALS: POINTS_DECIMALS,
    tier: tier,
    strategy: strategy,
    tierIds: tierIds,
    strategyIds: strategyIds,
    probabilitySum: probabilitySum,
    rawExpectedMean: rawExpectedMean,
  }
}
