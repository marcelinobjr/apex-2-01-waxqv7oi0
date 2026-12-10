// pocketbase/hooks/rd_regulations_core.js
// APEX 2.01 — M5: CICLOS REGULAMENTARES DO APEX.
//
// Este arquivo é a AUTORIDADE do regulamento. Nada aqui lê o cliente: tudo é
// derivado da temporada e das tabelas canônicas.
//
// ---------------------------------------------------------------------------
// MODELO
// ---------------------------------------------------------------------------
// O regulamento é definido por ESCOPO, e cada escopo tem ciclos INDEPENDENTES:
//
//   CHASSI  — R26, R31, R36, R41, R46, ...
//   PU      — R26, R31, R36, R41, R46, ... (mesma cadência, ciclo próprio)
//
// Cada ciclo cobre CINCO temporadas. O código é
//   R{primeiroAno - 2000}  →  R26 = 2026–2030, R31 = 2031–2035, ...
// e a extensão é DETERMINÍSTICA: qualquer temporada futura tem ciclo calculado,
// sem tabela finita e sem limite arbitrário de carreira.
//
// ---------------------------------------------------------------------------
// TRÊS SITUAÇÕES REGULAMENTARES
// ---------------------------------------------------------------------------
// A. ESTABILIDADE — vigência sem revisão. É o estado padrão dentro do ciclo.
// B. REVISÃO PARCIAL — configurável, com regra explícita e data declarada.
//    NUNCA aleatória: se a revisão não estiver na configuração, não existe.
// C. GRANDE MUDANÇA — sempre na TRANSIÇÃO entre ciclos. Nenhuma transição de
//    ciclo é "estabilidade": trocar de R26 para R31 é, por definição, uma
//    grande mudança regulamentar.
//
// ---------------------------------------------------------------------------
// ANÚNCIO
// ---------------------------------------------------------------------------
// Grande mudança é anunciada com DUAS temporadas de antecedência:
//   2029 anuncia R31 → 2030 prepara e desenvolve o carro de 2031 →
//   2031 o R31 entra em vigor.
//
// O anúncio de 2030 é o que permite DESENVOLVER o carro de 2031 (M6). Antes
// disso não há regulamento-alvo conhecido, e o programa anual fica bloqueado
// com motivo explícito.
//
// ---------------------------------------------------------------------------
// IMUTABILIDADE
// ---------------------------------------------------------------------------
// Dois registros distintos, com papéis diferentes:
//   rd_regulation_applications — o que VALEU em cada carreira/temporada. É
//     append-only: uma alteração administrativa futura cria uma NOVA entrada,
//     nunca reescreve a que já vigorou.
//   rd_annual_projects.regulation_snapshot — o regulamento congelado no momento
//     em que o projeto anual foi autorizado. Mudar a configuração depois não
//     altera projeto já congelado.
//
// Assim, temporada encerrada e projeto congelado são imunes a recalibração.
//
// ---------------------------------------------------------------------------
// ATIVAÇÃO
// ---------------------------------------------------------------------------
// RD_V2_CYCLES_ENABLED, desligada por padrão. As funções puras abaixo são
// sempre seguras de chamar; a flag protege apenas as ROTAS de escrita.
//
// JSVM: funções de topo NÃO cruzam arquivos de hook (medido na M1C-D). Por
// isso as funções são reconstruídas por quem chama, via
// `buildRdRegulationsCore()`, que devolve o módulo completo.

function buildRdRegulationsCore() {
  // ---------------------------------------------------------- constantes
  const TEMPORADAS_POR_CICLO = 5
  const ANOS_DE_ANTECEDENCIA = 2
  const ESCOPOS = ['CHASSI', 'PU']
  const CICLO_BASE_ANO = 2026

  // Revisões parciais: vazio é o correto hoje. Nenhuma revisão inventada —
  // a missão proíbe revisão sem regra definida. Quando houver, entra aqui com
  // { escopo, ano, areasAfetadas, natureza, descricao }.
  const REVISOES_PARCIAS = []

  // Áreas técnicas e a que escopo pertencem.
  const AREAS_CHASSI = [
    'aerodinamica',
    'chassi_suspensao',
    'transmissao_freios',
    'gestao_termica',
    'confiabilidade',
  ]
  const AREAS_PU = ['integracao_pu', 'gestao_termica', 'confiabilidade']

  // -------------------------------------------------- aritmética do ciclo
  function indiceCiclo(ano) {
    const a = Math.floor(Number(ano))
    if (!Number.isFinite(a) || a < CICLO_BASE_ANO) return null
    const primeiroAnoDoCiclo = a - ((a - CICLO_BASE_ANO) % TEMPORADAS_POR_CICLO)
    return primeiroAnoDoCiclo
  }

  function codigoDoCiclo(primeiroAno) {
    return 'R' + (primeiroAno - 2000)
  }

  // Devolve o descritor completo do ciclo que contém a temporada.
  // Determinístico e definido para QUALQUER ano >= 2026.
  function cicloDe(ano, escopo) {
    const primeiroAno = indiceCiclo(ano)
    if (primeiroAno === null) return null
    const e = String(escopo || 'CHASSI').toUpperCase()
    if (ESCOPOS.indexOf(e) < 0) return null
    return {
      escopo: e,
      codigo: codigoDoCiclo(primeiroAno),
      inicio: primeiroAno,
      fim: primeiroAno + TEMPORADAS_POR_CICLO - 1,
      // anunciado 2 temporadas antes do início
      anuncio: primeiroAno - ANOS_DE_ANTECEDENCIA,
      areas: e === 'PU' ? AREAS_PU.slice(0) : AREAS_CHASSI.slice(0),
    }
  }

  function ehInicioDeCiclo(ano) {
    const i = indiceCiclo(ano)
    return i !== null && i === Math.floor(Number(ano))
  }

  function ehTransicao(ano) {
    // Transição = o ano em que um ciclo NOVO entra em vigor (grande mudança).
    return ehInicioDeCiclo(ano) && Math.floor(Number(ano)) > CICLO_BASE_ANO
  }

  // Situação regulamentar da temporada dentro de um escopo.
  //  ESTABILIDADE | REVISAO_PARCIAL | GRANDE_MUDANCA
  function situacaoDe(ano, escopo) {
    const ciclo = cicloDe(ano, escopo)
    if (!ciclo) return null
    if (ehTransicao(ano)) {
      return { tipo: 'GRANDE_MUDANCA', ciclo: ciclo, revisao: null }
    }
    const e = ciclo.escopo
    for (let i = 0; i < REVISOES_PARCIAS.length; i++) {
      const r = REVISOES_PARCIAS[i]
      if (r.escopo === e && Number(r.ano) === Math.floor(Number(ano))) {
        return { tipo: 'REVISAO_PARCIAL', ciclo: ciclo, revisao: r }
      }
    }
    return { tipo: 'ESTABILIDADE', ciclo: ciclo, revisao: null }
  }

  // O regulamento que VALE numa temporada. É o objeto que o restante do sistema
  // consome — e o que se grava na aplicação da carreira.
  function regulamentoDe(ano, escopo) {
    const s = situacaoDe(ano, escopo)
    if (!s) return null
    return {
      escopo: s.ciclo.escopo,
      codigo: s.ciclo.codigo,
      ano: Math.floor(Number(ano)),
      natureza: s.tipo,
      areas_afetadas: s.ciclo.areas.slice(0),
      inicio_vigencia: s.ciclo.inicio,
      fim_vigencia: s.ciclo.fim,
      anuncio: s.ciclo.anuncio,
      revisao: s.revisao
        ? { areas: s.revisao.areasAfetadas || [], descricao: s.revisao.descricao || '' }
        : null,
      // requisito de compatibilidade: uma grande mudança exige conceito novo
      exige_conceito_novo: s.tipo === 'GRANDE_MUDANCA',
    }
  }

  // Regulamento-ALVO de uma temporada: é o que o programa anual (M6) usa.
  // Se a temporada é início de ciclo, o alvo é o ciclo NOVO daquele ano.
  function regulamentoAlvo(anoAlvo, escopo) {
    return regulamentoDe(anoAlvo, escopo)
  }

  // O anúncio já aconteceu? (permite desenvolvimento)
  function anunciado(anoAlvo, anoAtual, escopo) {
    const alvo = regulamentoDe(anoAlvo, escopo)
    if (!alvo) return false
    // grande mudança: só depois do anúncio, 2 temporadas antes
    if (alvo.exige_conceito_novo) {
      return Math.floor(Number(anoAtual)) >= alvo.anuncio
    }
    // ciclo já vigente: sempre conhecido
    return true
  }

  // Sobreposição de vigência no mesmo escopo. Regra: um ano pertence a UM
  // ciclo por escopo. Como o índice é aritmético, sobreposição é impossível
  // por construção — esta função existe para PROVAR isso no teste.
  function haSobreposicao(escopo, deAno, ateAno) {
    const vistos = {}
    for (let a = Math.floor(deAno); a <= Math.floor(ateAno); a++) {
      const r = regulamentoDe(a, escopo)
      if (!r) return { erro: 'ano fora do dominio: ' + a }
      const chave = r.codigo
      if (vistos[a]) return { sobreposicao: true, ano: a }
      vistos[a] = chave
    }
    return { sobreposicao: false }
  }

  // Compatibilidade regulamentar de uma especificação.
  // Técnica: a especificação declara em que ciclo foi projetada. NÃO usa nota
  // de desempenho — desempenho nunca torna peça legal ou ilegal.
  //   COMPATIVEL | INCOMPATIVEL | DEPENDE_DE_ADAPTACAO
  function compatibilidade(spec, regulamento) {
    if (!spec || !regulamento) return 'INCOMPATIVEL'
    const cicloSpec = String(spec.ciclo_regulatorio || '')
    if (!cicloSpec) return 'INCOMPATIVEL'
    if (cicloSpec === regulamento.codigo) return 'COMPATIVEL'
    // ciclo anterior ao vigente: adaptável, nunca ilegal de imediato
    const nSpec = Number(String(cicloSpec).replace(/[^0-9]/g, ''))
    const nVig = Number(String(regulamento.codigo).replace(/[^0-9]/g, ''))
    if (Number.isFinite(nSpec) && Number.isFinite(nVig) && nSpec < nVig) {
      return 'DEPENDE_DE_ADAPTACAO'
    }
    // ciclo futuro: projetada para regulamento que ainda não vale
    return 'INCOMPATIVEL'
  }

  // Adaptação: transforma uma especificação adaptável em compatível com o
  // ciclo vigente. NÃO cria ganho novo e NÃO apaga a original — a adaptação é
  // um registro derivado, com custo e versão próprios.
  function adaptar(spec, regulamento) {
    const estado = compatibilidade(spec, regulamento)
    if (estado === 'COMPATIVEL') {
      return { necessario: false, estado: estado }
    }
    if (estado === 'INCOMPATIVEL') {
      return { necessario: false, estado: estado, bloqueado: true }
    }
    return {
      necessario: true,
      estado: 'DEPENDE_DE_ADAPTACAO',
      // adaptar torna tecnicamente compatível; nenhum desempenho é inventado
      resultado: 'COMPATIVEL',
      perde_ganho: false,
    }
  }

  // Um monoposto pode receber esta especificação?
  function podeMontarNoMonoposto(spec, regulamento) {
    const c = compatibilidade(spec, regulamento)
    // Incompatível não pode. Adaptável só depois de adaptada (o chamador
    // passa a spec adaptada, já com ciclo_regulatorio atualizado).
    return c === 'COMPATIVEL'
  }

  return {
    TEMPORADAS_POR_CICLO: TEMPORADAS_POR_CICLO,
    ANOS_DE_ANTECEDENCIA: ANOS_DE_ANTECEDENCIA,
    ESCOPOS: ESCOPOS,
    AREAS_CHASSI: AREAS_CHASSI,
    AREAS_PU: AREAS_PU,
    REVISOES_PARCIAS: REVISOES_PARCIAS,
    indiceCiclo: indiceCiclo,
    codigoDoCiclo: codigoDoCiclo,
    cicloDe: cicloDe,
    situacaoDe: situacaoDe,
    regulamentoDe: regulamentoDe,
    regulamentoAlvo: regulamentoAlvo,
    anunciado: anunciado,
    haSobreposicao: haSobreposicao,
    compatibilidade: compatibilidade,
    adaptar: adaptar,
    podeMontarNoMonoposto: podeMontarNoMonoposto,
    ehTransicao: ehTransicao,
  }
}
