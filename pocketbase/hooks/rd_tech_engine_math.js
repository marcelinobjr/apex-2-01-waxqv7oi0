// pocketbase/hooks/rd_tech_engine_math.js
// APEX 2.01 — M2: MOTOR MATEMÁTICO DO P&D (funções puras, sem I/O).
//
// Tudo aqui é determinístico e testável: DADO um estado, DEVOLVE um número.
// Nenhuma escrita de banco, nenhuma leitura de usuário, nenhum sorteio fora da
// seed informada. É isso que permite provar o balanceamento por simulação.
//
// COMPOSIÇÃO DO GANHO (na ordem em que os fatores agem):
//
//     ganho = pontos_do_tier[resultado] × multiplicador_da_estrategia
//             × Q (infraestrutura) × M (gestor) × R (retornos decrescentes)
//
// REGRAS QUE O CÓDIGO RESPEITA:
//
// - NÃO existe multiplicador genérico de duração. O prazo já está no tier.
// - NÃO existe multiplicador de resultado duplicado: o multiplicador por
//   resultado vive em `strategy.mult` e é aplicado UMA vez, aqui.
// - A distribuição de probabilidade é ABSOLUTA e soma 100%; o déficit de
//   instalação ACRESCENTA fracasso e redistribui o resto proporcionalmente
//   (sem estourar 100%).
// - R(a) = max(0,15; 1 − ((max(0; a − 60))/39)²) aplica-se só a ganho
//   POSITIVO. Perdas têm tratamento separado, sem depender de margem.
//
// JSVM: função de topo, módulo construído dentro dela. Sem `const` de topo.

function buildRdTechEngineMath() {
  // -------------------------------------------------------------- util
  function clamp(v, lo, hi) {
    if (!Number.isFinite(v)) return lo
    return v < lo ? lo : v > hi ? hi : v
  }
  function round(v, decimals) {
    const f = Math.pow(10, decimals)
    return Math.round(v * f) / f
  }

  // ============================================================
  // INFRAESTRUTURA
  // F = média dos níveis relevantes / 5   (níveis 1..5)
  // Q = 0,7 + 0,3 × F
  // ============================================================
  function facilityFactor(niveis) {
    const arr = Array.isArray(niveis) ? niveis : []
    if (arr.length === 0) return 0
    let soma = 0
    let conta = 0
    for (let i = 0; i < arr.length; i++) {
      const n = Number(arr[i])
      if (Number.isFinite(n) && n > 0) {
        soma += Math.min(5, Math.max(1, n))
        conta++
      }
    }
    if (conta === 0) return 0
    return soma / conta / 5
  }
  function qualityFactor(F) {
    return 0.7 + 0.3 * clamp(F, 0, 1)
  }

  // ============================================================
  // PROBABILIDADES COM INFRAESTRUTURA
  //
  // A referência (nível 5) é absoluta. Cada ponto de F abaixo de 1 acrescenta
  // 0,10 de fracasso (0,10 × (1 − F)). O acréscimo sai dos resultados
  // positivos, proporcionalmente ao peso de cada um, e o total é forçado a
  // somar exatamente 1 — sem distribuição estourando.
  //
  // Quanto MELHOR a instalação, MENOR o fracasso: nunca o contrário.
  // ============================================================
  function redistributeWithFacility(strategyDistribution, F) {
    const d = strategyDistribution || {}
    const fracassoBase = Number(d.FAILURE || 0)
    const penal = 0.1 * (1 - clamp(F, 0, 1))
    const fracassoNovo = clamp(fracassoBase + penal, 0, 1)

    // positivos = tudo o que não é fracasso
    const positivos = {
      EXCEPTIONAL: Number(d.EXCEPTIONAL || 0),
      NORMAL: Number(d.NORMAL || 0),
      LIMITED: Number(d.LIMITED || 0),
      CONCEPT_ERROR: Number(d.CONCEPT_ERROR || 0),
    }
    let somaPos = 0
    for (const k in positivos) somaPos += positivos[k]

    const alvo = Math.max(0, 1 - fracassoNovo)
    const out = {}
    if (somaPos <= 0) {
      // sem positivos: tudo em fracasso (cenário degenerado)
      out.EXCEPTIONAL = 0
      out.NORMAL = 0
      out.LIMITED = 0
      out.CONCEPT_ERROR = 0
      out.FAILURE = 1
      return out
    }
    const escala = alvo / somaPos
    for (const k in positivos) out[k] = positivos[k] * escala
    out.FAILURE = fracassoNovo

    // correção de arredondamento: garante soma EXATA de 1
    let soma = 0
    for (const k in out) soma += out[k]
    out.NORMAL += 1 - soma
    return out
  }

  // ============================================================
  // GESTOR
  // M = 1 + 0,008 × modificador de desenvolvimento do arquétipo
  // Exemplos da missão: −5 → 0,96 · 0 → 1,00 · +6 → 1,048 · +12 → 1,096
  // ============================================================
  function managerFactor(modificador) {
    const m = Number(modificador)
    if (!Number.isFinite(m)) return 1
    return 1 + 0.008 * m
  }

  // ============================================================
  // RETORNOS TECNOLÓGICOS DECRESCENTES
  // R(a) = max(0,15; 1 − (max(0; a − 60)/39)²)
  // ============================================================
  function diminishingReturn(conhecimento) {
    const a = Number(conhecimento)
    if (!Number.isFinite(a)) return 1
    const excedente = Math.max(0, a - 60)
    const razao = excedente / 39
    const r = 1 - razao * razao
    return Math.max(0.15, r)
  }

  // ============================================================
  // GANHO POSITIVO
  //
  // pontos = pontos_do_tier[resultado] × mult_da_estrategia[resultado]
  // ganho  = pontos × Q × M × R
  //
  // `conhecimento` é o referencial RELEVANTE (fronteira histórica / compatível),
  // nunca "o atributo da peça instalada".
  // ============================================================
  function positiveGain(params) {
    const t = params.tier
    const s = params.strategy
    const resultado = String(params.outcome || '').toUpperCase()
    if (!t || !s || !t.points) return 0
    const ponto = Number(t.points[resultado])
    if (!Number.isFinite(ponto)) return 0
    const mult = Number(s.mult && s.mult[resultado])
    if (!Number.isFinite(mult)) return 0
    const Q = qualityFactor(params.F)
    const M = managerFactor(params.managerModifier)
    const R = diminishingReturn(params.knowledge)
    return ponto * mult * Q * M * R
  }

  // ============================================================
  // ERRO DE CONCEITO — DELTA COM SINAL
  //
  // Até 50% do ganho NORMAL do tier, com sinal da seed. Positivo respeita os
  // modificadores (Q × M × R). Negativo é PERDA: não depende de margem até 99,
  // e instalações melhores NÃO aumentam a gravidade (a perda é limitada pela
  // magnitude do tier, não ampliada por Q).
  // ============================================================
  function conceptErrorDelta(params) {
    const t = params.tier
    if (!t || !t.points) return 0
    const base = Number(t.points.NORMAL) * 0.5
    const negativo = params.sign < 0
    if (negativo) {
      // Perda: magnitude cheia do tier, independente de instalação e gestor.
      // Uma instalação melhor não pode piorar o erro.
      return -base
    }
    const Q = qualityFactor(params.F)
    const M = managerFactor(params.managerModifier)
    const R = diminishingReturn(params.knowledge)
    return base * Q * M * R
  }

  // ============================================================
  // LIMITE TECNOLÓGICO EFETIVO
  //
  // O ganho é limitado pela margem até 99 considerando o CONHECIMENTO já
  // alcançado — não a peça instalada. Assim, quem chegou a 99 no passado e
  // sofreu downgrade pode recuperar com novo investimento (o conhecimento
  // permanece), e instalar versão antiga não abre margem artificial.
  // ============================================================
  function applyTechnologicalLimit(params) {
    const ganho = Number(params.gain || 0)
    if (ganho <= 0) return ganho
    const conhecimento = clamp(Number(params.knowledge || 0), 0, 99)
    const margem = Math.max(0, 99 - conhecimento)
    return Math.min(ganho, margem)
  }

  // ============================================================
  // GANHO FINAL de um projeto — junta tudo na ordem canônica.
  // ============================================================
  function resolveGain(params) {
    const t = params.tier
    const s = params.strategy
    const resultado = String(params.outcome || '').toUpperCase()

    if (resultado === 'FAILURE' || resultado === 'FAILED') {
      return { gain: 0, kind: 'FAILURE', removable: false }
    }
    if (resultado === 'CONCEPT_ERROR') {
      const delta = conceptErrorDelta({
        tier: t,
        sign: params.sign >= 0 ? 1 : -1,
        F: params.F,
        managerModifier: params.managerModifier,
        knowledge: params.knowledge,
      })
      if (delta >= 0) {
        return {
          gain: applyTechnologicalLimit({
            gain: delta,
            knowledge: params.knowledge,
          }),
          kind: 'CONCEPT_ERROR_POSITIVE',
          removable: false,
        }
      }
      // Perda: aplicada integralmente, com piso no atributo (0..99). O piso é
      // tratamento separado — não usa a fórmula de retorno decrescente.
      const atual = clamp(Number(params.currentAttribute || 0), 0, 99)
      const perdaFinal = -Math.min(Math.abs(delta), atual)
      return { gain: perdaFinal, kind: 'CONCEPT_ERROR_NEGATIVE', removable: true }
    }

    const bruto = positiveGain({
      tier: t,
      strategy: s,
      outcome: resultado,
      F: params.F,
      managerModifier: params.managerModifier,
      knowledge: params.knowledge,
    })
    const limitado = applyTechnologicalLimit({ gain: bruto, knowledge: params.knowledge })
    return { gain: limitado, kind: resultado, removable: false }
  }

  // ============================================================
  // SORTEIO DETERMINÍSTICO
  //
  // Sem RNG do sistema: a seed vem do projeto (project_seed). Mesma seed e
  // mesma distribuição = mesmo resultado, sempre. É o que garante que
  // reprocessar não gere novo sorteio.
  // ============================================================
  function seededUnit(seed) {
    // hash FNV-1a de 32 bits → [0,1)
    const texto = String(seed === undefined || seed === null ? '' : seed)
    let h = 2166136261
    for (let i = 0; i < texto.length; i++) {
      h ^= texto.charCodeAt(i)
      h = Math.imul(h, 16777619) >>> 0
    }
    // mistura final para evitar padrão em seeds curtas
    h ^= h >>> 13
    h = Math.imul(h, 0x5bd1e995) >>> 0
    h ^= h >>> 15
    return (h >>> 0) / 4294967296
  }

  // Sorteia o resultado respeitando a distribuição informada.
  // Ordem fixa de leitura (EXCEPTIONAL → NORMAL → LIMITED → CONCEPT_ERROR →
  // FAILURE) para que a mesma seed dê o mesmo resultado.
  function rollOutcome(seed, distribuicao) {
    const d = distribuicao || {}
    const u = seededUnit(seed)
    let acumulado = 0
    const ordem = ['EXCEPTIONAL', 'NORMAL', 'LIMITED', 'CONCEPT_ERROR', 'FAILURE']
    for (let i = 0; i < ordem.length; i++) {
      const k = ordem[i]
      const p = Number(d[k] || 0)
      if (p <= 0) continue
      acumulado += p
      if (u < acumulado) return k
    }
    // fallback determinístico: o último com peso
    for (let i = ordem.length - 1; i >= 0; i--) {
      if (Number(d[ordem[i]] || 0) > 0) return ordem[i]
    }
    return 'NORMAL'
  }

  // Sinal do erro de conceito, também determinístico.
  function conceptErrorSign(seed) {
    return seededUnit(String(seed) + '::sign') < 0.5 ? -1 : 1
  }

  return {
    facilityFactor: facilityFactor,
    qualityFactor: qualityFactor,
    redistributeWithFacility: redistributeWithFacility,
    managerFactor: managerFactor,
    diminishingReturn: diminishingReturn,
    positiveGain: positiveGain,
    conceptErrorDelta: conceptErrorDelta,
    applyTechnologicalLimit: applyTechnologicalLimit,
    resolveGain: resolveGain,
    seededUnit: seededUnit,
    rollOutcome: rollOutcome,
    conceptErrorSign: conceptErrorSign,
    round: round,
    clamp: clamp,
  }
}
