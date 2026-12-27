/**
 * PERFIS DE PINTURA DAS 33 EQUIPES — LIV-01 / LIV-01B/01C (26/12/2026)
 *
 * O CONTRATO
 * ----------
 * Cada equipe tem um perfil de pintura: três cores HEX (principal, secundária,
 * destaque) e oito regiões, cada uma apontando para UMA dessas três cores. É a
 * fonte de verdade da aparência — o raster final é derivado, nunca o contrário.
 *
 * A CHAVE É O teamId CANÔNICO (`team_0001`), nunca o nome nem o índice. O campo
 * `equipe` é informativo para a tela; usá-lo como chave de junção quebraria no
 * dia em que um nome ganhasse acento ou mudasse.
 *
 * A PALETA É SEPARADA DA PALETA DE UI
 * -----------------------------------
 * `Team.corPrimaria` / `corSecundaria` em `src/data/game.ts` continuam sendo a
 * identidade de interface (cards, gráficos, badges). Este arquivo tem a sua
 * própria paleta, para repintar o carro não mexer na UI. São coisas diferentes
 * que por acaso começam parecidas.
 *
 * DE ONDE VIERAM AS CORES
 * -----------------------
 * Principal e secundária: `teamsRaw` de `src/data/game.ts`. Destaque: proposta
 * visual do documento LIV-01. Mercedes usa exatamente as três cores aprovadas
 * pelo proprietário.
 *
 * OS QUATRO MODELOS DE DISTRIBUIÇÃO (do documento LIV-01)
 * -------------------------------------------------------
 *   A — contraste esportivo:      S | P | S | S | D | P | D | P
 *   B — corpo e espinha dominam:  S | P | S | P | D | P | D | P
 *   C — contraste de sidepods:    S | P | P | S | D | S | D | P
 *   D — nariz contrastante:       S | S | S | P | D | P | D | P
 * (ordem: asa_dianteira | bico | asa_traseira | espinha | halo | sidepod |
 *  cintura | corpo)
 *
 * Os quatro modelos foram EXPANDIDOS em objetos de oito regiões: a letra nunca
 * é a configuração final, ela só explica como o perfil nasceu.
 */

import type { Team } from '@/data/game'

/** Uma das três cores do perfil. */
export type PapelDeCor = 'principal' | 'secundaria' | 'destaque'

/** As oito regiões pintáveis do carro. */
export type RegiaoDePintura =
  | 'asa_dianteira'
  | 'bico'
  | 'asa_traseira'
  | 'espinha'
  | 'halo'
  | 'sidepod'
  | 'cintura'
  | 'corpo'

/** Ordem canônica das regiões — a mesma em todo o sistema. */
export const REGIOES: readonly RegiaoDePintura[] = [
  'asa_dianteira',
  'bico',
  'asa_traseira',
  'espinha',
  'halo',
  'sidepod',
  'cintura',
  'corpo',
]

/** As oito regiões, cada uma apontando para um papel de cor. */
export type MapaDeRegioes = Readonly<Record<RegiaoDePintura, PapelDeCor>>

/** Três cores HEX sRGB, normalizadas em maiúsculas. */
export interface CoresDaPintura {
  readonly principal: string
  readonly secundaria: string
  readonly destaque: string
}

/** O perfil completo de uma equipe. */
export interface PerfilDePintura {
  readonly teamId: string
  /** Nome legível, informativo. NUNCA chave. */
  readonly equipe: string
  readonly codigo: string
  /** Arquivo da vista superior no repositório de assets. */
  readonly assetOriginal: string
  readonly cores: CoresDaPintura
  readonly regioes: MapaDeRegioes
}

/** Versão do conjunto de máscaras/asset-base que este perfil pressupõe. */
export const PRESET_VERSION = 'LIV-01.1'
/** Versão do conjunto de máscaras de região. */
export const MASCARA_VERSION = 'geo-1'

/**
 * OS 33 PERFIS.
 *
 * Um por teamId do catálogo, nenhum faltante, nenhum duplicado.
 */
export const PERFIS_DE_PINTURA: Readonly<Record<string, PerfilDePintura>> = {
  team_0001: {
    teamId: 'team_0001',
    equipe: 'Mercedes',
    codigo: 'MER',
    assetOriginal: 'VS_0019.png',
    cores: { principal: '#00D2BE', secundaria: '#0D0D0D', destaque: '#B8F5EE' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0002: {
    teamId: 'team_0002',
    equipe: 'McLaren',
    codigo: 'MCL',
    assetOriginal: 'VS_0018.png',
    cores: { principal: '#FF8000', secundaria: '#1A1A1A', destaque: '#86D9F5' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'principal',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0003: {
    teamId: 'team_0003',
    equipe: 'Ferrari',
    codigo: 'FER',
    assetOriginal: 'VS_0011.png',
    cores: { principal: '#E8002D', secundaria: '#1E1E1E', destaque: '#FFD200' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'principal',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0004: {
    teamId: 'team_0004',
    equipe: 'Red Bull Racing',
    codigo: 'RBR',
    assetOriginal: 'VS_0023.png',
    cores: { principal: '#3671C6', secundaria: '#141E30', destaque: '#FFD200' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'principal',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'secundaria',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0005: {
    teamId: 'team_0005',
    equipe: 'Aston Martin',
    codigo: 'AMR',
    assetOriginal: 'VS_0005.png',
    cores: { principal: '#075246', secundaria: '#C4D531', destaque: '#E4F18A' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0006: {
    teamId: 'team_0006',
    equipe: 'Audi',
    codigo: 'AUD',
    assetOriginal: 'VS_0006.png',
    cores: { principal: '#D4D6D8', secundaria: '#D82932', destaque: '#20252B' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'secundaria',
      asa_traseira: 'secundaria',
      espinha: 'principal',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0007: {
    teamId: 'team_0007',
    equipe: 'Williams',
    codigo: 'WIL',
    assetOriginal: 'VS_0028.png',
    cores: { principal: '#17469D', secundaria: '#F4F5F8', destaque: '#9BC5F8' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'principal',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0008: {
    teamId: 'team_0008',
    equipe: 'Racing Bulls',
    codigo: 'RBU',
    assetOriginal: 'VS_0022.png',
    cores: { principal: '#F3F3F4', secundaria: '#183B9A', destaque: '#E82E3B' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'principal',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'secundaria',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0009: {
    teamId: 'team_0009',
    equipe: 'Haas',
    codigo: 'HAA',
    assetOriginal: 'VS_0013.png',
    cores: { principal: '#F3F4F5', secundaria: '#D62232', destaque: '#1B1E23' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'secundaria',
      asa_traseira: 'secundaria',
      espinha: 'principal',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0010: {
    teamId: 'team_0010',
    equipe: 'Alpine',
    codigo: 'ALP',
    assetOriginal: 'VS_0003.png',
    cores: { principal: '#1574C8', secundaria: '#E879BD', destaque: '#D5E8FF' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'principal',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'secundaria',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0011: {
    teamId: 'team_0011',
    equipe: 'Cadillac',
    codigo: 'CAD',
    assetOriginal: 'VS_0009.png',
    cores: { principal: '#EEEFF1', secundaria: '#1C1F25', destaque: '#C6A76A' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'secundaria',
      asa_traseira: 'secundaria',
      espinha: 'principal',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0012: {
    teamId: 'team_0012',
    equipe: 'Porsche',
    codigo: 'POR',
    assetOriginal: 'VS_0021.png',
    cores: { principal: '#F0F1F3', secundaria: '#CF242D', destaque: '#23262D' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'secundaria',
      asa_traseira: 'secundaria',
      espinha: 'principal',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0013: {
    teamId: 'team_0013',
    equipe: 'Honda',
    codigo: 'HON',
    assetOriginal: 'VS_0014.png',
    cores: { principal: '#ECEDEE', secundaria: '#CE1D29', destaque: '#25272C' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'secundaria',
      asa_traseira: 'secundaria',
      espinha: 'principal',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0014: {
    teamId: 'team_0014',
    equipe: 'Lamborghini',
    codigo: 'LAM',
    assetOriginal: 'VS_0016.png',
    cores: { principal: '#111318', secundaria: '#E7BC12', destaque: '#F7E3A1' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0015: {
    teamId: 'team_0015',
    equipe: 'Andretti',
    codigo: 'AND',
    assetOriginal: 'VS_0004.png',
    cores: { principal: '#F3F4F7', secundaria: '#1B3763', destaque: '#D72534' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'principal',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'secundaria',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0016: {
    teamId: 'team_0016',
    equipe: 'BYD',
    codigo: 'BYD',
    assetOriginal: 'VS_0008.png',
    cores: { principal: '#F1F2F4', secundaria: '#D72533', destaque: '#1F2937' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'principal',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0017: {
    teamId: 'team_0017',
    equipe: 'Penske',
    codigo: 'PEN',
    assetOriginal: 'VS_0020.png',
    cores: { principal: '#F3F3F4', secundaria: '#CE2734', destaque: '#1D1F22' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'principal',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'secundaria',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0018: {
    teamId: 'team_0018',
    equipe: 'Lotus',
    codigo: 'LOT',
    assetOriginal: 'VS_0017.png',
    cores: { principal: '#171717', secundaria: '#C9A45A', destaque: '#F2DC9D' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0019: {
    teamId: 'team_0019',
    equipe: 'Toyota',
    codigo: 'TOY',
    assetOriginal: 'VS_0027.png',
    cores: { principal: '#F5F5F5', secundaria: '#E52230', destaque: '#1C1E22' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'secundaria',
      asa_traseira: 'secundaria',
      espinha: 'principal',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0020: {
    teamId: 'team_0020',
    equipe: 'Benetton',
    codigo: 'BEN',
    assetOriginal: 'VS_0007.png',
    cores: { principal: '#E8CD31', secundaria: '#0A8A58', destaque: '#1B55AE' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'principal',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'secundaria',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0021: {
    teamId: 'team_0021',
    equipe: 'Copersucar',
    codigo: 'COP',
    assetOriginal: 'VS_0010.png',
    cores: { principal: '#F2F3F4', secundaria: '#185790', destaque: '#D4A849' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'principal',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0022: {
    teamId: 'team_0022',
    equipe: 'Alfa Romeo',
    codigo: 'ALF',
    assetOriginal: 'VS_0001.png',
    cores: { principal: '#8C1831', secundaria: '#F2F2F2', destaque: '#15171B' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'principal',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0023: {
    teamId: 'team_0023',
    equipe: 'AlphaTauri',
    codigo: 'ATU',
    assetOriginal: 'VS_0002.png',
    cores: { principal: '#17233B', secundaria: '#F1F3F7', destaque: '#A6BACD' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0024: {
    teamId: 'team_0024',
    equipe: 'Fittipaldi',
    codigo: 'FIT',
    assetOriginal: 'VS_0012.png',
    cores: { principal: '#E1B822', secundaria: '#171718', destaque: '#FFF0AD' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0025: {
    teamId: 'team_0025',
    equipe: 'Jordan',
    codigo: 'JOR',
    assetOriginal: 'VS_0015.png',
    cores: { principal: '#0D7448', secundaria: '#E6C611', destaque: '#F9ED94' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'principal',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'secundaria',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0026: {
    teamId: 'team_0026',
    equipe: 'Renault',
    codigo: 'REN',
    assetOriginal: 'VS_0024.png',
    cores: { principal: '#E8BB10', secundaria: '#181818', destaque: '#F3DF7A' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0027: {
    teamId: 'team_0027',
    equipe: 'Sauber',
    codigo: 'SAU',
    assetOriginal: 'VS_0025.png',
    cores: { principal: '#25CF37', secundaria: '#121714', destaque: '#B8F8A5' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0028: {
    teamId: 'team_0028',
    equipe: 'Toleman',
    codigo: 'TOL',
    assetOriginal: 'VS_0026.png',
    cores: { principal: '#F1F2F4', secundaria: '#192B4C', destaque: '#E3293B' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'secundaria',
      asa_traseira: 'secundaria',
      espinha: 'principal',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0029: {
    teamId: 'team_0029',
    equipe: 'Gurgel Racing',
    codigo: 'GUR',
    assetOriginal: 'VS_0029.png',
    cores: { principal: '#E8770A', secundaria: '#191C1F', destaque: '#F8D3A0' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'principal',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0030: {
    teamId: 'team_0030',
    equipe: 'Hotwells GP',
    codigo: 'HOT',
    assetOriginal: 'VS_0030.png',
    cores: { principal: '#8E1FCA', secundaria: '#111219', destaque: '#D7A7F5' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0031: {
    teamId: 'team_0031',
    equipe: 'De Tomaso Corse',
    codigo: 'DTC',
    assetOriginal: 'VS_0031.png',
    cores: { principal: '#E52632', secundaria: '#1D1C21', destaque: '#F4CF73' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'principal',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0032: {
    teamId: 'team_0032',
    equipe: 'Lotec Racing',
    codigo: 'LTC',
    assetOriginal: 'VS_0032.png',
    cores: { principal: '#0E5744', secundaria: '#D5B14B', destaque: '#FAE5A3' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
  team_0033: {
    teamId: 'team_0033',
    equipe: 'Venturi Motorsport',
    codigo: 'VEN',
    assetOriginal: 'VS_0033.png',
    cores: { principal: '#1D63D5', secundaria: '#151924', destaque: '#97BDFF' },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'principal',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  },
}

/** Lista na ordem canônica de teamId, para a galeria. */
export const PERFIS_EM_ORDEM: readonly PerfilDePintura[] = Object.keys(PERFIS_DE_PINTURA)
  .sort()
  .map((id) => PERFIS_DE_PINTURA[id])

/** Busca o perfil de uma equipe. `null` quando o ID não existe — falha explícita. */
export function perfilDoTime(teamId: string | null | undefined): PerfilDePintura | null {
  if (!teamId) return null
  return PERFIS_DE_PINTURA[teamId] ?? null
}

/** Normaliza `#rrggbb` para `#RRGGBB`. Devolve `null` se o formato for inválido. */
export function normalizarHex(hex: string | null | undefined): string | null {
  if (!hex) return null
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim())
  if (!m) return null
  return `#${m[1].toUpperCase()}`
}

/** Clareia um HEX misturando com branco. Usado para derivar o destaque. */
export function clarear(hex: string, quanto: number): string {
  const n = normalizarHex(hex)
  if (!n) return hex
  const v = parseInt(n.slice(1), 16)
  const canais = [v >> 16, (v >> 8) & 0xff, v & 0xff].map((c) =>
    Math.round(c + (255 - c) * Math.min(1, Math.max(0, quanto))),
  )
  return `#${canais
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`
}

/**
 * Perfil a partir de um objeto `Team`, com o catálogo como reserva.
 *
 * Se o teamId não estiver na tabela (equipe criada depois deste arquivo), monta
 * um perfil a partir das cores do catálogo em vez de devolver `null` — assim uma
 * equipe nova nunca fica sem pintura, e o modelo A é o padrão.
 */
export function perfilDoTeam(
  team: Pick<Team, 'id' | 'nome' | 'corPrimaria' | 'corSecundaria'> | null,
): PerfilDePintura | null {
  if (!team) return null
  const tabelado = perfilDoTime(team.id)
  if (tabelado) return tabelado
  const principal = normalizarHex(team.corPrimaria) ?? '#18233B'
  const secundaria = normalizarHex(team.corSecundaria) ?? '#2C3139'
  return {
    teamId: team.id,
    equipe: team.nome,
    codigo: team.id.replace(/[^0-9]/g, '').slice(-3),
    assetOriginal: '',
    cores: { principal, secundaria, destaque: clarear(principal, 0.6) },
    regioes: {
      asa_dianteira: 'secundaria',
      bico: 'principal',
      asa_traseira: 'secundaria',
      espinha: 'secundaria',
      halo: 'destaque',
      sidepod: 'principal',
      cintura: 'destaque',
      corpo: 'principal',
    },
  }
}

/** A cor efetiva de uma região, resolvida a partir do perfil. */
export function corDaRegiao(perfil: PerfilDePintura, regiao: RegiaoDePintura): string {
  return perfil.cores[perfil.regioes[regiao]]
}

/** Problema encontrado na validação. */
export interface ProblemaDePerfil {
  teamId: string
  campo: string
  mensagem: string
}

/**
 * VALIDA o conjunto de perfis. Devolve a lista de problemas — vazia é o esperado.
 *
 * Confere, como o contrato da missão pede: três cores em `#RRGGBB` válido e
 * normalizadas; exatamente as oito regiões e só elas; cada região apontando para
 * um dos três papéis; nenhum perfil sem equipe; teamId igual à chave.
 *
 * Não muta nada: é leitura pura.
 */
export function validarPerfis(
  perfis: Readonly<Record<string, PerfilDePintura>> = PERFIS_DE_PINTURA,
): ProblemaDePerfil[] {
  const problemas: ProblemaDePerfil[] = []
  const papeis: PapelDeCor[] = ['principal', 'secundaria', 'destaque']

  for (const [chave, perfil] of Object.entries(perfis)) {
    if (perfil.teamId !== chave) {
      problemas.push({
        teamId: chave,
        campo: 'teamId',
        mensagem: `teamId "${perfil.teamId}" não bate com a chave "${chave}"`,
      })
    }
    if (!perfil.equipe.trim()) {
      problemas.push({ teamId: chave, campo: 'equipe', mensagem: 'equipe vazia' })
    }
    for (const papel of papeis) {
      const cor = perfil.cores[papel]
      const norm = normalizarHex(cor)
      if (!norm) {
        problemas.push({
          teamId: chave,
          campo: `cores.${papel}`,
          mensagem: `"${cor}" não é #RRGGBB`,
        })
      } else if (cor !== norm) {
        problemas.push({
          teamId: chave,
          campo: `cores.${papel}`,
          mensagem: `"${cor}" não está normalizada em maiúsculas`,
        })
      }
    }
    const chavesDeRegiao = Object.keys(perfil.regioes)
    if (chavesDeRegiao.length !== REGIOES.length) {
      problemas.push({
        teamId: chave,
        campo: 'regioes',
        mensagem: `${chavesDeRegiao.length} regiões; esperado ${REGIOES.length}`,
      })
    }
    for (const regiao of REGIOES) {
      const papel = perfil.regioes[regiao]
      if (!papel) {
        problemas.push({ teamId: chave, campo: `regioes.${regiao}`, mensagem: 'região ausente' })
      } else if (!papeis.includes(papel)) {
        problemas.push({
          teamId: chave,
          campo: `regioes.${regiao}`,
          mensagem: `papel "${papel}" inválido`,
        })
      }
    }
    for (const extra of chavesDeRegiao) {
      if (!(REGIOES as readonly string[]).includes(extra)) {
        problemas.push({
          teamId: chave,
          campo: `regioes.${extra}`,
          mensagem: 'região desconhecida',
        })
      }
    }
  }

  return problemas
}

/** Exporta um perfil como JSON copiável, com as regiões expandidas. */
export function perfilParaJson(perfil: PerfilDePintura): string {
  const papeis = {
    principal: perfil.cores.principal,
    secundaria: perfil.cores.secundaria,
    destaque: perfil.cores.destaque,
  }
  return JSON.stringify(
    {
      equipe: perfil.equipe,
      teamId: perfil.teamId,
      schemaVersion: PRESET_VERSION,
      mascaraVersion: MASCARA_VERSION,
      principal: perfil.cores.principal,
      secundaria: perfil.cores.secundaria,
      destaque: perfil.cores.destaque,
      regioes: perfil.regioes,
      papeis,
    },
    null,
    2,
  )
}
