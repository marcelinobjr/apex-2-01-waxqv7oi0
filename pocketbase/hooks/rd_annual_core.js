// pocketbase/hooks/rd_annual_core.js
// APEX 2.01 — M6: MOTOR DE DESENVOLVIMENTO DO MONOPOSTO DA PRÓXIMA TEMPORADA.
//
// Programa ESTRUTURAL, independente do P&D incremental. Não fabrica peça, não
// instala nada, não toca o carro atual. Produz um CONCEITO para a próxima
// temporada, que só será promovido na etapa G.
//
// ---------------------------------------------------------------------------
// QUANDO O PROGRAMA LIBERA
// ---------------------------------------------------------------------------
// Depois do encerramento oficial de METADE dos GPs previstos:
//   ceil(totalGPs / 2).  24 GPs → GP 12 · 16 → 8 · 12 → 6.
// Sprint, treino e classificação NÃO contam como GP concluído.
//
// ---------------------------------------------------------------------------
// FILOSOFIAS (parâmetros experimentais, configuráveis e versionados)
// ---------------------------------------------------------------------------
//                    investimento   GPs(24)   envelope por atributo
//   CONTINUIDADE     US$ 0          —         nenhum ganho estrutural
//   EVOLUCAO         US$ 6M         6         −1 a +3
//   REFORMULACAO     US$ 12M        8         −4 a +6
//   REVOLUCAO        US$ 20M        10        −8 a +10
//
// O envelope é limite POTENCIAL POR ATRIBUTO AFETADO — não um ganho aplicado a
// todos os atributos indistintamente.
//
// Custo de preparação e produção física ficam FORA (política industrial).
//
// ---------------------------------------------------------------------------
// PRAZO EM CALENDÁRIOS PERSONALIZADOS
// ---------------------------------------------------------------------------
//   prazo ajustado = ceil(prazo24 × totalGPs / 24)
//   16 GPs: 4 / 6 / 7 · 12 GPs: 3 / 4 / 5   (Evolução, Reformulação, Revolução)
// Os CUSTOS não escalam com o calendário (decisão do proprietário).
//
// ---------------------------------------------------------------------------
// RISCO DE ERRO DE CONCEITO (probabilidade global, por nível de instalação)
// ---------------------------------------------------------------------------
//             N1   N2   N3   N4   N5
//   EVOLUCAO  15%  12%   9%   6%   3%
//   REFORM.   30%  24%  18%  12%   8%
//   REVOLUCAO 50%  40%  30%  22%  15%
//   CONTINUIDADE: sem sorteio estrutural.
//
// A probabilidade é GLOBAL e ÚNICA por projeto — nunca multiplicada pelo número
// de atributos. Os eventos de conceito são CORRELACIONADOS: um erro atinge um
// conjunto coerente de áreas, não um atributo isolado.
//
// Interpolação para níveis fracionários: linear entre os dois níveis vizinhos.
//
// ---------------------------------------------------------------------------
// DETERMINISMO
// ---------------------------------------------------------------------------
// Seed persistida no projeto. Mesma seed + mesma configuração = mesmo
// resultado, sempre. Recarregar ou reprocessar NUNCA sorteia de novo, e
// cancelar+recriar não é caminho para novo sorteio (a seed nasce do projeto e
// o resultado congelado é definitivo).
//
// JSVM: funções de topo não cruzam arquivos — o módulo é reconstruído por quem
// chama, com buildRdAnnualCore().

function buildRdAnnualCore() {
  // ------------------------------------------------------------ constantes
  const CONFIG_VERSION = 1
  const GPS_BASE = 24

  const FILOSOFIAS = {
    CONTINUIDADE: {
      id: 'CONTINUIDADE',
      label: 'Continuidade',
      investimento: 0,
      gps24: 0,
      envelopeMin: 0,
      envelopeMax: 0,
      risco: null, // sem sorteio estrutural
    },
    EVOLUCAO: {
      id: 'EVOLUCAO',
      label: 'Evolução',
      investimento: 6000000,
      gps24: 6,
      envelopeMin: -1,
      envelopeMax: 3,
      risco: { 1: 0.15, 2: 0.12, 3: 0.09, 4: 0.06, 5: 0.03 },
    },
    REFORMULACAO: {
      id: 'REFORMULACAO',
      label: 'Reformulação',
      investimento: 12000000,
      gps24: 8,
      envelopeMin: -4,
      envelopeMax: 6,
      risco: { 1: 0.3, 2: 0.24, 3: 0.18, 4: 0.12, 5: 0.08 },
    },
    REVOLUCAO: {
      id: 'REVOLUCAO',
      label: 'Revolução',
      investimento: 20000000,
      gps24: 10,
      envelopeMin: -8,
      envelopeMax: 10,
      risco: { 1: 0.5, 2: 0.4, 3: 0.3, 4: 0.22, 5: 0.15 },
    },
  }

  // Áreas de desenvolvimento a partir dos oito atributos existentes.
  // NÃO existe nono atributo esportivo.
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
      atributos: ['brakingPerformance', 'chassisReliability'],
      instalacoes: ['design_center', 'factory'],
    },
    {
      id: 'integracao_pu',
      // NÃO desenvolve potência nem confiabilidade interna do fornecedor:
      // atua sobre como o carro usa a PU.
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

  // Eventos de conceito CORRELACIONADOS: cada um atinge um conjunto coerente
  // de áreas. É o que evita resultado tecnicamente incoerente (ex.: ganho em
  // refrigeração e perda em aerodinâmica com a mesma causa).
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
      areas: ['chassi_suspensao', 'transmissao_freios'],
      descricao: 'Cinemática da suspensão conflita com a transmissão.',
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
    if (f.gps24 === 0) return 0 // continuidade não tem prazo de pesquisa
    return Math.ceil((f.gps24 * total) / GPS_BASE)
  }

  // Probabilidade de erro de conceito, com interpolação linear entre níveis.
  function riscoDeErro(filosofia, nivelInstalacao) {
    const f = FILOSOFIAS[String(filosofia || '').toUpperCase()]
    if (!f) return null
    if (!f.risco) return 0 // continuidade: sem sorteio estrutural
    const nivel = clamp(Number(nivelInstalacao), 1, 5)
    const baixo = Math.floor(nivel)
    const alto = Math.ceil(nivel)
    if (baixo === alto) return f.risco[baixo]
    const fracao = nivel - baixo
    return f.risco[baixo] * (1 - fracao) + f.risco[alto] * fracao
  }

  // Nível efetivo das instalações relevantes (média dos níveis presentes
  // no estado da carreira, para as instalações da área).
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
    if (n === 0) return 1 // fail-closed: sem leitura, o pior nível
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

  // Resultado do projeto: um delta por atributo, dentro do envelope.
  // Sorteio determinístico pela seed, eventos CORRELACIONADOS por área.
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
    const uErro = seededUnit(seed + '::erro')
    const erro = uErro < pErro

    // Sorteio de evento correlacionado (um só, global)
    const uEvento = seededUnit(seed + '::evento')
    const idxEvento = Math.floor(uEvento * EVENTOS.length) % EVENTOS.length
    const evento = EVENTOS[idxEvento]

    // O ENVELOPE É POR ATRIBUTO, NÃO POR ÁREA. Um atributo aparece em mais de
    // uma área (chassisReliability em transmissao_freios, integracao_pu e
    // confiabilidade; thermalManagement em integracao_pu e gestao_termica;
    // mechanicalGrip em chassi_suspensao e confiabilidade; aeroEfficiency em
    // aerodinamica e gestao_termica). Somar a contribuição de cada área
    // ESTOURAVA o envelope — medido: EVOLUCAO chegava a 4,28 com teto 3.
    // Correção: cada ATRIBUTO recebe UM único sorteio, e o envelope vale para
    // ele. O erro de conceito é aplicado se QUALQUER área do atributo estiver
    // no evento, mantendo a correlação entre os atributos do mesmo evento.
    const deltas = {}
    const atributosVistos = {}
    for (let i = 0; i < AREAS.length; i++) {
      const area = AREAS[i]
      for (let j = 0; j < area.atributos.length; j++) {
        const attr = area.atributos[j]
        if (atributosVistos[attr]) continue
        atributosVistos[attr] = true

        const u = seededUnit(seed + '::mag::' + attr)
        let pos = f.envelopeMin + u * (f.envelopeMax - f.envelopeMin)

        let noEvento = false
        for (let k = 0; k < AREAS.length; k++) {
          if (AREAS[k].atributos.indexOf(attr) < 0) continue
          if (erro && evento.areas.indexOf(AREAS[k].id) >= 0) noEvento = true
        }
        if (noEvento) {
          const u2 = seededUnit(seed + '::erro::mag::' + attr)
          pos = f.envelopeMin + u2 * (f.envelopeMin < 0 ? f.envelopeMin * 0.5 : 0)
          if (pos > 0) pos = f.envelopeMin
        }

        deltas[attr] = Math.round(clamp(pos, f.envelopeMin, f.envelopeMax) * 100) / 100
      }
    }

    return {
      filosofia: f.id,
      erroConceito: erro,
      probabilidadeErro: Math.round(pErro * 10000) / 10000,
      evento: erro ? { id: evento.id, areas: evento.areas, descricao: evento.descricao } : null,
      deltas: deltas,
      nota: erro
        ? 'Erro de conceito correlacionado: as áreas ' +
          evento.areas.join(', ') +
          ' sofreram juntas.'
        : 'Resultado dentro do envelope da filosofia.',
    }
  }

  // Relatório técnico parcial — determinístico pela seed e pelo progresso.
  // Instalações melhores produzem relatórios MAIS PRECISOS (menos dispersão).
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

  // Valida a janela: o projeto precisa caber entre a autorização e o
  // congelamento (último GP oficial da temporada).
  function validarJanela(params) {
    const metade = metadeDoCalendario(params.totalGPs)
    const prazo = prazoAjustado(params.filosofia, params.totalGPs)
    if (metade === null || prazo === null) {
      return { ok: false, motivo: 'CALENDARIO_INVALIDO' }
    }
    const gpsRestantes =
      Math.floor(Number(params.totalGPs)) - Math.floor(Number(params.gpsConcluidos || 0))
    if (prazo === 0) {
      // continuidade não precisa de prazo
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
    FILOSOFIAS: FILOSOFIAS,
    AREAS: AREAS,
    EVENTOS: EVENTOS,
    metadeDoCalendario: metadeDoCalendario,
    prazoAjustado: prazoAjustado,
    riscoDeErro: riscoDeErro,
    nivelEfetivo: nivelEfetivo,
    areasAfetadasPelaFilosofia: areasAfetadasPelaFilosofia,
    resolverResultado: resolverResultado,
    relatorioParcial: relatorioParcial,
    validarJanela: validarJanela,
    seededUnit: seededUnit,
  }
}
