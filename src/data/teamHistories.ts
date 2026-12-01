/**
 * Histórico das equipes — isto é DADO, não layout.
 *
 * Fica fora do componente para poder ser corrigido sem mexer em tela.
 *
 * REGRA DE HONESTIDADE (01/12/2026)
 * ---------------------------------
 * `titulos` só recebe número quando a equipe REALMENTE ganhou o Mundial de
 * Construtores. Fonte verificada em 01/12/2026: Ferrari 16 · McLaren 10 ·
 * Williams 9 · Mercedes 9 · Lotus 7 · Red Bull 6 · Renault 2 · Benetton 1.
 * Todas as outras ficam com 0 — inclusive as que venceram corridas ou tiveram
 * campeão de pilotos, porque é outra conta.
 *
 * As equipes de projeto do jogo (BYD, Hotwells, Gurgel, Lotec, Venturi) não
 * recebem título inventado: o texto descreve o que elas são no jogo. Histórico
 * curto e verdadeiro vale mais que parágrafo bonito e falso.
 */

export interface HistoricoEquipe {
  /** 2 a 3 linhas — é o que aparece no card do passo Universo. */
  resumo: string
  /** Mundiais de CONSTRUTORES. `null` = equipe de projeto do jogo. */
  titulos: number | null
  /** Ano de estreia/fundação, quando é fato conhecido. */
  desde?: number
}

const H = (resumo: string, titulos: number | null, desde?: number): HistoricoEquipe => ({
  resumo,
  titulos,
  desde,
})

export const TEAM_HISTORIES: Record<string, HistoricoEquipe> = {
  // ---------------- F1 atual
  team_0001: H(
    'Estreou na F1 em 1954 com Fangio e saiu em 1955. Voltou em 2010 assumindo a Brawn e emendou oito títulos seguidos entre 2014 e 2021.',
    9,
    1954,
  ),
  team_0002: H(
    'Fundada por Bruce McLaren em 1963, estreou na F1 em 1966. Viveu a era Senna/Prost e voltou ao título em 2024.',
    10,
    1963,
  ),
  team_0003: H(
    'A única equipe presente em todos os campeonatos desde 1950. Dona do recorde de títulos de construtores.',
    16,
    1950,
  ),
  team_0004: H(
    'Nasceu em 2005 da compra da Jaguar. Vieram quatro títulos com Vettel e dois com Verstappen, em 2022 e 2023.',
    6,
    2005,
  ),
  team_0005: H(
    'Marca britânica que correu na F1 em 1959 e 1960 e voltou como equipe de fábrica em 2021, herdando a estrutura da Racing Point.',
    0,
    1959,
  ),
  team_0006: H(
    'Marca alemã com passagem vitoriosa em Le Mans e no rali. Entra na F1 como equipe de fábrica em 2026, assumindo a Sauber.',
    0,
    2026,
  ),
  team_0007: H(
    'Fundada por Frank Williams em 1977. Nove títulos de construtores, o último em 1997 com Villeneuve.',
    9,
    1977,
  ),
  team_0008: H(
    'A equipe de Faenza, herdeira da Minardi: passou por Toro Rosso e AlphaTauri antes do nome atual. Formou Vettel e Verstappen.',
    0,
    1985,
  ),
  team_0009: H(
    'Primeira equipe americana licenciada na F1 desde 1986. Estreou em 2016 com estrutura enxuta e parceria técnica externa.',
    0,
    2016,
  ),
  team_0010: H(
    'Marca esportiva da Renault. Assumiu a equipe de fábrica francesa em 2021, depois de anos como Renault e Lotus.',
    0,
    2021,
  ),
  team_0011: H(
    'Divisão de competição da General Motors. Entra como a 11ª equipe do grid e traz uma montadora americana de volta à F1.',
    0,
    2026,
  ),

  // ---------------- outras marcas e equipes de projeto
  team_0012: H(
    'Marca alemã de esportivos com pedigree em Le Mans. No jogo entra com projeto próprio de chassi e ambição de fábrica.',
    0,
  ),
  team_0013: H(
    'Construtora japonesa que correu com chassi próprio nos anos 1960 e virou fornecedora de motor dominante nos anos 1980 e 1990.',
    0,
    1964,
  ),
  team_0014: H(
    'Fabricante italiana que forneceu motores de F1 entre 1989 e 1993, inclusive com chassi próprio sob a bandeira Modena.',
    0,
    1989,
  ),
  team_0015: H(
    'Estrutura da família Andretti, com décadas de IndyCar. Mario Andretti foi campeão de pilotos em 1978 correndo pela Lotus.',
    0,
  ),
  team_0016: H(
    'Montadora chinesa de elétricos. Projeto de estreia do jogo, sem passagem anterior pela F1 — a equipe nasce com estrutura nova.',
    null,
  ),
  team_0017: H(
    'Império americano do automobilismo. Correu na F1 entre 1974 e 1977 e venceu o GP da Áustria de 1976 com John Watson.',
    0,
    1974,
  ),
  team_0018: H(
    'A equipe de Colin Chapman, revolucionária no chassi monocoque e no efeito solo. Sete títulos, o último em 1978.',
    7,
    1958,
  ),
  team_0019: H(
    'Maior montadora do Japão. Correu com equipe própria de 2002 a 2009 sem vencer e voltou como fornecedora de motor.',
    0,
    2002,
  ),
  team_0020: H(
    'Equipe italiana dos anos 1980 e 1990. Ganhou o Mundial de Construtores de 1995 com Schumacher e foi vendida à Renault em 2000.',
    1,
    1986,
  ),
  team_0021: H(
    'Projeto brasileiro nascido em 1975 da cooperativa Copersucar com os irmãos Fittipaldi. Correu até 1982.',
    0,
    1975,
  ),
  team_0022: H(
    'Venceu os dois primeiros campeonatos de pilotos da história, em 1950 e 1951. Voltou várias vezes, a última delas em 2019.',
    0,
    1950,
  ),
  team_0023: H(
    'Nome da equipe de Faenza entre 2020 e 2023, ligado à marca de vestuário do grupo. Voltou a se chamar Racing Bulls.',
    0,
    2020,
  ),
  team_0024: H(
    'Equipe dos irmãos Emerson e Wilson Fittipaldi, de 1975 a 1982. Emerson já era campeão mundial quando fundou o time.',
    0,
    1975,
  ),
  team_0025: H(
    'A equipe de Eddie Jordan, de 1991 a 2005. Primeira vitória no GP da Bélgica de 1998, com Damon Hill.',
    0,
    1991,
  ),
  team_0026: H(
    'Montadora francesa com dois títulos de construtores, em 2005 e 2006. Antes disso foi a fornecedora de motor dominante dos anos 1990.',
    2,
    1977,
  ),
  team_0027: H(
    'Equipe suíça fundada por Peter Sauber, no grid desde 1993. Foi a base da equipe de fábrica da Audi a partir de 2026.',
    0,
    1993,
  ),
  team_0028: H(
    'Equipe britânica dos anos 1980, onde Ayrton Senna estreou na F1 em 1984. Correu até 1985, antes de virar Benetton.',
    0,
    1981,
  ),
  team_0029: H(
    'Projeto de estreia inspirado na Gurgel, fabricante brasileira de veículos. Sem passagem anterior pela F1.',
    null,
  ),
  team_0030: H(
    'Equipe de projeto do jogo, sediada no Reino Unido. Entra como estreante, sem histórico no Mundial.',
    null,
  ),
  team_0031: H(
    'Marca italiana de esportivos que construiu carros de F1 no começo dos anos 1960 e voltou ao grid em 1970.',
    0,
    1961,
  ),
  team_0032: H(
    'Preparadora alemã de carros de competição. Projeto de estreia do jogo, sem passagem anterior pela F1.',
    null,
  ),
  team_0033: H(
    'Marca francesa de esportivos elétricos, com equipe na Fórmula E. Estreia na F1 como projeto do jogo.',
    null,
  ),
}

export function historicoDaEquipe(teamId?: string | null): HistoricoEquipe {
  if (!teamId) return { resumo: '', titulos: null }
  return TEAM_HISTORIES[teamId] || { resumo: '', titulos: null }
}

/** Texto curto: "9 títulos mundiais" · "1 título mundial" · "sem títulos mundiais". */
export function textoDeTitulos(titulos: number | null): string {
  if (titulos === null) return 'equipe de projeto'
  if (titulos === 0) return 'sem títulos mundiais'
  return titulos === 1 ? '1 título mundial' : `${titulos} títulos mundiais`
}
