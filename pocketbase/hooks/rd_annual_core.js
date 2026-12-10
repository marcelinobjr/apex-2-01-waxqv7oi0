// pocketbase/hooks/rd_annual_core.js
// APEX 2.01 — M6: MOTOR DE DESENVOLVIMENTO DO MONOPOSTO DA PRÓXIMA TEMPORADA.
// REBALANCEADO EM 10/12/2026 (M6-BAL) — ver bloco "VERSÃO 2" abaixo.
//
// Programa ESTRUTURAL, independente do P&D incremental. Não fabrica peça, não
// instala nada, não toca o carro atual. Produz um CONCEITO para a próxima
// temporada, que só será promovido na etapa G.
//
// ===========================================================================
// VERSÃO 2 — o que mudou e por quê
// ===========================================================================
// A v1 usava distribuição UNIFORME dentro do envelope. Com os mesmos envelopes
// nos três tiers, o valor esperado dava quase igual no meio e o risco punia mais
// que o ganho, então EVOLUÇÃO dominava sempre (medido: +5,9 vs −7,7 no nível 3).
//
// A v2 separa duas coisas que estavam juntas:
//   (1) OCORRÊNCIA do erro de conceito — um único sorteio GLOBAL por projeto,
//       com a probabilidade do nível de instalação. NUNCA por atributo.
//   (2) MAGNITUDE do resultado — distribuição TRIANGULAR, com média condicional
//       diferente para atributo afetado e não afetado pelo erro.
//
// Isso deixa o valor esperado crescer com a ambição (Evolução → Revolução),
// preservando variância alta e cauda negativa na Revolução.
//
// ===========================================================================
// CORREÇÃO DE CONTAGEM: SÃO OITO ATRIBUTOS
// ===========================================================================
// A v1 mapeava apenas 7 atributos: faltava `tyrePreservation` (Preservação dos
// pneus). O contrato canônico (src/data/rdConfig.ts, RD_ATTRIBUTE_LABELS) tem
// OITO. Corrigido. Nenhum nono atributo foi criado.
//
// ===========================================================================
// DISTRIBUIÇÕES (v2)
// ===========================================================================
//                         normal                      afetado pelo erro
//   CONTINUIDADE    sem ganho estrutural          —
//   EVOLUÇÃO        Triangular(0; 1,5; 3)         Triangular(−1; −0,5; 0)
//   REFORMULAÇÃO    Triangular(0; 3; 6)           Triangular(−4; −2; 0)
//   REVOLUÇÃO       Triangular(0; 7; 10)          Triangular(−8; −4; 0)
//
// Média de uma triangular(a; c; b) = (a + b + c) / 3:
//   EVOLUÇÃO    normal 1,5     erro −0,5
//   REFORMULAÇÃO normal 3,0    erro −2,0
//   REVOLUÇÃO   normal 5,6667  erro −4,0
//
// Valor esperado de um atributo PLENAMENTE EXPOSTO ao evento:
//   E = (1 − p) × média_normal + p × média_erro
// Reproduz as 15 referências do contrato (ver rd_m6_bal_selftest.js).
//
// ===========================================================================
// REGRAS PRESERVADAS
// ===========================================================================
//  - Envelopes NÃO foram ampliados: mínimo/máximo continuam os aprovados.
//  - Custos e prazos NÃO mudaram.
//  - Probabilidades de erro NÃO mudaram.
//  - Erro é CORRELACIONADO: um evento global atinge um conjunto coerente de
//    áreas; atributos fora do evento seguem no ramo normal.
//  - Seed determinística persistida; cancelar/recarregar/reprocessar não sorteia
//    de novo.
//  - Nenhum ganho retroativo em projeto já congelado (CONFIG_VERSION gravado).
//
// JSVM: funções de topo não cruzam arquivos — o módulo é reconstruído por quem
// chama, com buildRdAnnualCore().

function buildRdAnnualCore() {
  // ------------------------------------------------------------ constantes
  const CONFIG_VERSION = 2
  const GPS_BASE = 24

  // ------------------------------------------------ OITO atributos canônicos
  // Fonte única: src/data/rdConfig.ts (RD_ATTRIBUTE_LABELS).
  const ATRIBUTOS = [
    'aeroDownforce',
    'aeroEfficiency',
    'mechanicalGrip',
    'chassisBalance',
    'brakingPerformance',
    'tyrePreservation',
    'thermalManagement',
    'chassisReliability',
  ]

  const FILOSOFIAS = {
    CONTINUIDADE: {
      id: 'CONTINUIDADE',
      label: 'Continuidade',
      investimento: 0,
      gps24: 0,
      // sem ganho estrutural: envelope nulo, sem sorteio
      envelopeMin: 0,
      envelopeMax: 0,
      normal: null,
      erro: null,
      risco: null,
    },
    EVOLUCAO: {
      id: 'EVOLUCAO',
      label: 'Evolução',
      investimento: 6000000,
      gps24: 6,
      envelopeMin: -1,
      envelopeMax: 3,
      // Triangular(mínimo; moda; máximo)
      normal: { min: 0, mode: 1.5, max: 3 },
      erro: { min: -1, mode: -0.5, max: 0 },
      risco: { 1: 0.15, 2: 0.12, 3: 0.09, 4: 0.06, 5: 0.03 },
    },
    REFORMULACAO: {
      id: 'REFORMULACAO',
      label: 'Reformulação',
      investimento: 12000000,
      gps24: 8,
      envelopeMin: -4,
      envelopeMax: 6,
      normal: { min: 0, mode: 3, max: 6 },
      erro: { min: -4, mode: -2, max: 0 },
      risco: { 1: 0.3, 2: 0.24, 3: 0.18, 4: 0.12, 5: 0.08 },
    },
    REVOLUCAO: {
      id: 'REVOLUCAO',
      label: 'Revolução',
      investimento: 20000000,
      gps24: 10,
      envelopeMin: -8,
      envelopeMax: 10,
      normal: { min: 0, mode: 7, max: 10 },
      erro: { min: -8, mode: -4, max: 0 },
      risco: { 1: 0.5, 2: 0.4, 3: 0.3, 4: 0.22, 5: 0.15 },
    },
  }

  // Áreas de engenharia. Cada uma declara os atributos que PODE desenvolver.
  // `tyrePreservation` entra por Pneus (gestão de degradação), como no P&D
  // incremental (RD_CATEGORY_TARGETS.tyre).
  const AREAS = [
    {
      id: 'aerodinamica',
      atributos: ['aeroDownforce', 'aeroEfficiency'],
      instalacoes: ['cfd_cluster', 'wind_tunnel'],
    },
    {
      id: 'chassi_suspensao',
      atributos: ['mechanicalGrip', 'chassisBalance'],
      instalacoes: ['design_center', 'factory'],
    },
    {
      id: 'transmissao_freios',
      atributos: ['brakingPerformance', 'chassisBalance'],
      instalacoes: ['design_center', 'factory'],
    },
    {
      id: 'pneus',
      atributos: ['tyrePreservation', 'mechanicalGrip'],
      instalacoes: ['design_center', 'wind_tunnel'],
    },
    {
      id: 'integracao_pu',
      atributos: ['thermalManagement', 'chassisReliability'],
      instalacoes: ['cfd_cluster', 'design_center'],
    },
    {
      id: 'gestao_termica',
      atributos: ['thermalManagement', 'aeroEfficiency'],
      instalacoes: ['cfd_cluster', 'wind_tunnel'],
    },
    {
      id: 'confiabilidade',
      atributos: ['chassisReliability', 'mechanicalGrip'],
      instalacoes: ['design_center', 'factory'],
    },
  ]

  // Eventos de conceito CORRELACIONADOS. Um único evento global por projeto;
  // atingem um conjunto coerente de áreas.
  const EVENTOS = [
    {
      id: 'INTEGRACAO_PU',
      areas: ['integracao_pu', 'gestao_termica', 'confiabilidade'],
      descricao: 'Integração da PU compromete refrigeração, confiabilidade e fluxo aerodinâmico.',
    },
    {
      id: 'PLATAFORMA_AERO',
      areas: ['aerodinamica', 'gestao_termica'],
      descricao: 'Plataforma aerodinâmica não entrega o escoamento previsto.',
    },
    {
      id: 'CINEMATICA',
      areas: ['chassi_suspensao', 'transmissao_freios', 'pneus'],
      descricao: 'Cinemática da suspensão conflita com transmissão e uso dos pneus.',
    },
    {
      id: 'ESTRUTURA',
      areas: ['confiabilidade', 'chassi_suspensao'],
      descricao: 'Alívio estrutural compromete a rigidez torsional.',
    },
  ]

  // --------------------------------------------------------------- util
  function clamp(v, lo, hi) {
    if (!Number.isFinite(v)) return lo
    return v < lo ? lo : v > hi ? hi : v
  }
  function round2(v) {
    return Math.round(v * 100) / 100
  }
  function seededUnit(seed) {
    const str = String(seed === undefined || seed === null ? '' : seed)
    let h = 2166136261
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i)
      h = Math.imul(h, 16777619) >>> 0
    }
    h ^= h >>> 13
    h = Math.imul(h, 0x5bd1e995) >>> 0
    h ^= h >>> 15
    return (h >>> 0) / 4294967296
  }

  // ------------------------------------------------- DISTRIBUIÇÃO TRIANGULAR
  // Sorteio de uma triangular por inversão da CDF, a partir de u ∈ [0,1).
  //   se u < Fc:  x = a + sqrt(u × (b−a) × (c−a))
  //   senão:      x = b − sqrt((1−u) × (b−a) × (b−c))
  // onde a=mínimo, b=máximo, c=moda. Determinístico e sem RNG do sistema.
  function triangular(u, t) {
    if (!t) return 0
    const a = Number(t.min)
    const b = Number(t.max)
    const c = Number(t.mode)
    if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) return 0
    if (b === a) return a
    // moda fora do intervalo: degenera para o mais próximo
    const modo = clamp(c, a, b)
    const Fc = (modo - a) / (b - a)
    const x =
      u < Fc
        ? a + Math.sqrt(u * (b - a) * (modo - a))
        : b - Math.sqrt((1 - u) * (b - a) * (b - modo))
    return clamp(x, a, b)
  }
  function mediaTriangular(t) {
    if (!t) return 0
    return (Number(t.min) + Number(t.mode) + Number(t.max)) / 3
  }

  // ------------------------------------------------------- prazos e metade
  function metadeDoCalendario(totalGPs) {
    const n = Math.floor(Number(totalGPs))
    if (!Number.isFinite(n) || n <= 0) return null
    return Math.ceil(n / 2)
  }

  function prazoAjustado(filosofia, totalGPs) {
    const f = FILOSOFIAS[String(filosofia || '').toUpperCase()]
    const total = Math.floor(Number(totalGPs))
    if (!f || !Number.isFinite(total) || total <= 0) return null
    if (f.gps24 === 0) return 0
    return Math.ceil((f.gps24 * total) / GPS_BASE)
  }

  // Probabilidade de erro de conceito com interpolação linear entre níveis.
  function riscoDeErro(filosofia, nivelInstalacao) {
    const f = FILOSOFIAS[String(filosofia || '').toUpperCase()]
    if (!f) return null
    if (!f.risco) return 0
    const nivel = clamp(Number(nivelInstalacao), 1, 5)
    const baixo = Math.floor(nivel)
    const alto = Math.ceil(nivel)
    if (baixo === alto) return f.risco[baixo]
    const fracao = nivel - baixo
    return f.risco[baixo] * (1 - fracao) + f.risco[alto] * fracao
  }

  // Valor esperado de UM atributo plenamente exposto ao evento de erro.
  // É a referência de contrato: E = (1−p) × média_normal + p × média_erro.
  function valorEsperadoAtributo(filosofia, nivelInstalacao) {
    const f = FILOSOFIAS[String(filosofia || '').toUpperCase()]
    if (!f) return null
    if (f.id === 'CONTINUIDADE') return 0
    const p = riscoDeErro(f.id, nivelInstalacao)
    return (1 - p) * mediaTriangular(f.normal) + p * mediaTriangular(f.erro)
  }

  // Nível efetivo das instalações relevantes.
  function nivelEfetivo(areas, facilitiesState) {
    const fac = facilitiesState || {}
    let soma = 0
    let n = 0
    const vistas = {}
    for (let i = 0; i < areas.length; i++) {
      const area = areas[i]
      for (let j = 0; j < area.instalacoes.length; j++) {
        const nome = area.instalacoes[j]
        if (vistas[nome]) continue
        vistas[nome] = true
        const v = Number(fac[nome])
        if (Number.isFinite(v) && v > 0) {
          soma += clamp(v, 1, 5)
          n++
        }
      }
    }
    if (n === 0) return 1 // fail-closed
    return soma / n
  }

  function areasAfetadasPelaFilosofia(id) {
    const f = FILOSOFIAS[String(id || '').toUpperCase()]
    if (!f) return []
    if (f.id === 'CONTINUIDADE') return []
    return AREAS.map(function (a) {
      return a.id
    })
  }

  // Atributos do escopo técnico do conceito: união de todos os atributos das
  // áreas. Nenhum ganho fora daqui (não se cria ganho para o que não está no
  // escopo).
  function atributosDoEscopo() {
    const vistos = {}
    const out = []
    for (let i = 0; i < AREAS.length; i++) {
      for (let j = 0; j < AREAS[i].atributos.length; j++) {
        const a = AREAS[i].atributos[j]
        if (vistos[a]) continue
        vistos[a] = true
        out.push(a)
      }
    }
    return out
  }

  // ------------------------------------------------------------- RESULTADO
  //
  // Ordem do sorteio (fixa, para determinismo):
  //   1. ocorrência do erro  → UM sorteio global
  //   2. evento de conceito  → UM sorteio global (só relevante se houve erro)
  //   3. magnitude por ATRIBUTO → UM sorteio por atributo, no ramo que lhe cabe
  //
  // O atributo é sorteado UMA vez, mesmo participando de várias áreas — é isso
  // que impede acumular contribuição duplicada.
  function resolverResultado(params) {
    const f = FILOSOFIAS[String(params.filosofia || '').toUpperCase()]
    if (!f) return null
    const seed = String(params.seed || '')

    if (f.id === 'CONTINUIDADE') {
      return {
        filosofia: 'CONTINUIDADE',
        erroConceito: false,
        evento: null,
        deltas: {},
        nota: 'Continuidade preserva o conceito existente; não gera ganho estrutural.',
      }
    }

    const nivel = clamp(Number(params.nivelInstalacao || 1), 1, 5)
    const pErro = riscoDeErro(f.id, nivel)
    const erro = seededUnit(seed + '::erro') < pErro

    const idxEvento = Math.floor(seededUnit(seed + '::evento') * EVENTOS.length) % EVENTOS.length
    const evento = EVENTOS[idxEvento]

    // atributos atingidos pelo evento (só importa se houve erro)
    const atingidos = {}
    if (erro) {
      for (let i = 0; i < evento.areas.length; i++) {
        const areaId = evento.areas[i]
        for (let j = 0; j < AREAS.length; j++) {
          if (AREAS[j].id !== areaId) continue
          for (let k = 0; k < AREAS[j].atributos.length; k++)
            atingidos[AREAS[j].atributos[k]] = true
        }
      }
    }

    const deltas = {}
    const escopo = atributosDoEscopo()
    for (let i = 0; i < escopo.length; i++) {
      const attr = escopo[i]
      const afetado = erro && atingidos[attr] === true
      const dist = afetado ? f.erro : f.normal
      const u = seededUnit(seed + '::mag::' + attr)
      let v = triangular(u, dist)
      // clamp no envelope aprovado — nunca ampliar
      v = clamp(v, f.envelopeMin, f.envelopeMax)
      deltas[attr] = round2(v)
    }

    // atributos do contrato que não pertencem a área alguma não existem; mas se
    // algum atributo canônico ficar de fora, ele entra explicitamente com 0 para
    // que o contrato dos oito seja sempre honrado.
    for (let i = 0; i < ATRIBUTOS.length; i++) {
      if (deltas[ATRIBUTOS[i]] === undefined) deltas[ATRIBUTOS[i]] = 0
    }

    return {
      filosofia: f.id,
      erroConceito: erro,
      probabilidadeErro: Math.round(pErro * 10000) / 10000,
      evento: erro ? { id: evento.id, areas: evento.areas, descricao: evento.descricao } : null,
      atributosAfetados: erro ? Object.keys(atingidos).sort() : [],
      deltas: deltas,
      nota: erro
        ? 'Erro de conceito correlacionado: as áreas ' +
          evento.areas.join(', ') +
          ' sofreram juntas.'
        : 'Resultado dentro do envelope da filosofia.',
    }
  }

  // Aplica o resultado ao conhecimento existente, respeitando o teto de 99 e a
  // margem. É a ponte para a etapa G — não promove nada agora.
  function aplicarAoConhecimento(params) {
    const deltas = params.deltas || {}
    const conhecimento = params.conhecimento || {}
    const out = {}
    for (const attr in deltas) {
      const atual = clamp(Number(conhecimento[attr] || 0), 0, 99)
      const bruto = Number(deltas[attr] || 0)
      let novo
      if (bruto >= 0) {
        // ganho limitado pela margem até 99 — teto nunca passa de 99
        novo = Math.min(99, atual + Math.min(bruto, Math.max(0, 99 - atual)))
      } else {
        // perda tem piso em 0
        novo = Math.max(0, atual + bruto)
      }
      out[attr] = Math.round(novo * 100) / 100
    }
    return out
  }

  // Relatório técnico parcial — determinístico pela seed e pelo progresso.
  function relatorioParcial(params) {
    const f = FILOSOFIAS[String(params.filosofia || '').toUpperCase()]
    if (!f || f.id === 'CONTINUIDADE') {
      return { texto: 'Continuidade: sem pesquisa em andamento.', precisao: 1 }
    }
    const progresso = clamp(Number(params.progresso || 0), 0, 1)
    const nivel = clamp(Number(params.nivelInstalacao || 1), 1, 5)
    const seed = String(params.seed || '')
    const ruido = (1 - progresso) * (1.2 - 0.2 * nivel)
    const u = seededUnit(seed + '::rel::' + Math.round(progresso * 10))
    const desvio = (u - 0.5) * ruido

    if (desvio > 0.25) return { texto: 'Promissora', precisao: nivel }
    if (desvio > 0.05) return { texto: 'Dentro das expectativas', precisao: nivel }
    if (desvio > -0.15) return { texto: 'Requer validação', precisao: nivel }
    if (desvio > -0.3) return { texto: 'Incertezas técnicas', precisao: nivel }
    return { texto: 'Risco elevado', precisao: nivel }
  }

  // Valida a janela entre autorização e congelamento.
  function validarJanela(params) {
    const metade = metadeDoCalendario(params.totalGPs)
    const prazo = prazoAjustado(params.filosofia, params.totalGPs)
    if (metade === null || prazo === null) {
      return { ok: false, motivo: 'CALENDARIO_INVALIDO' }
    }
    const gpsRestantes =
      Math.floor(Number(params.totalGPs)) - Math.floor(Number(params.gpsConcluidos || 0))
    if (prazo === 0) {
      return { ok: true, prazo: 0, metade: metade, gpsRestantes: gpsRestantes }
    }
    if (Number(params.gpsConcluidos || 0) < metade) {
      return { ok: false, motivo: 'LIBERADO_APOS_METADE', metade: metade, prazo: prazo }
    }
    if (prazo > gpsRestantes) {
      return { ok: false, motivo: 'SEM_JANELA', prazo: prazo, gpsRestantes: gpsRestantes }
    }
    return { ok: true, prazo: prazo, metade: metade, gpsRestantes: gpsRestantes }
  }

  return {
    CONFIG_VERSION: CONFIG_VERSION,
    ATRIBUTOS: ATRIBUTOS,
    FILOSOFIAS: FILOSOFIAS,
    AREAS: AREAS,
    EVENTOS: EVENTOS,
    metadeDoCalendario: metadeDoCalendario,
    prazoAjustado: prazoAjustado,
    riscoDeErro: riscoDeErro,
    valorEsperadoAtributo: valorEsperadoAtributo,
    mediaTriangular: mediaTriangular,
    nivelEfetivo: nivelEfetivo,
    areasAfetadasPelaFilosofia: areasAfetadasPelaFilosofia,
    atributosDoEscopo: atributosDoEscopo,
    resolverResultado: resolverResultado,
    aplicarAoConhecimento: aplicarAoConhecimento,
    relatorioParcial: relatorioParcial,
    validarJanela: validarJanela,
    seededUnit: seededUnit,
    triangular: triangular,
  }
}
