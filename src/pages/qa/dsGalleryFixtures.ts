/**
 * APEX-REDESIGN-00 — Fixtures da página demonstrativa do Design System.
 *
 * Dados 100% FICTÍCIOS e estáticos, criados APENAS para a página /qa/design-system.
 * NÃO conecta a nenhuma carreira real, serviço, PocketBase ou motor esportivo.
 *
 * APEX-ASSET-CANON-01: todas as imagens são resolvidas pelos resolvedores
 * canônicos do projeto (src/services/assetsResolver.ts / src/data/driverResolver.ts),
 * que apontam para o repositório oficial marcelinobjr/apex-gp-manager-2-0-skuogw348.
 * Nada é inventado, nada vem de IA ou PPT.
 */
import { getDriverPortrait } from '@/data/driverResolver'
import { resolveTeamCar, resolveTeamEmblem } from '@/services/assetsResolver'
import { BRAND_ASSETS } from '@/data/brandAssets'

// Equipe demonstrativa: Ferrari canônica do catálogo (team_0003 -> emblema_0011 / equipe_0011)
export const FERRARI = {
  id: 'team_0003',
  name: 'Scuderia Ferrari',
  emblemUrl: resolveTeamEmblem('team_0003'),
  carUrl: resolveTeamCar('team_0003'),
  // Cores apenas de referência visual do painel; nenhuma lógica é religada aqui.
  primaryHex: '#e10600',
  secondaryHex: '#fff200',
} as const

export const APEX_LOGO_URL = BRAND_ASSETS['marca-logo']

// Dupla de pilotos demonstrativa — IDs canônicos do catálogo driversData.
export const DEMO_DRIVERS = [
  {
    id: 'pil_0048',
    name: 'Charles Leclerc',
    short: 'LEC',
    number: 16,
    portraitUrl: getDriverPortrait('pil_0048'),
  },
  {
    id: 'pil_0035',
    name: 'Lewis Hamilton',
    short: 'HAM',
    number: 44,
    portraitUrl: getDriverPortrait('pil_0035'),
  },
] as const

export type DemoStandingRow = {
  pos: number
  teamId: string
  team: string
  points: number
  wins: number
  podiums: number
  status: 'lider' | 'na-zona' | 'fora'
}

// Classificação de construtores fictícia (não é a do jogo, é fixture de layout).
export const DEMO_CONSTRUCTOR_STANDINGS: DemoStandingRow[] = [
  {
    pos: 1,
    teamId: 'team_0003',
    team: 'Scuderia Ferrari',
    points: 412,
    wins: 7,
    podiums: 14,
    status: 'lider',
  },
  {
    pos: 2,
    teamId: 'team_0001',
    team: 'Mercedes',
    points: 388,
    wins: 5,
    podiums: 12,
    status: 'na-zona',
  },
  {
    pos: 3,
    teamId: 'team_0004',
    team: 'Red Bull',
    points: 355,
    wins: 4,
    podiums: 11,
    status: 'na-zona',
  },
  {
    pos: 4,
    teamId: 'team_0002',
    team: 'McLaren',
    points: 301,
    wins: 2,
    podiums: 8,
    status: 'na-zona',
  },
  {
    pos: 5,
    teamId: 'team_0005',
    team: 'Aston Martin',
    points: 246,
    wins: 1,
    podiums: 5,
    status: 'fora',
  },
  {
    pos: 6,
    teamId: 'team_0007',
    team: 'Williams',
    points: 168,
    wins: 0,
    podiums: 2,
    status: 'fora',
  },
]

export type DemoIndicador = {
  label: string
  value: string
  subValue: string
  delta: {
    value: string
    direction: 'up' | 'down' | 'flat'
    tone: 'positive' | 'negative' | 'neutral'
  }
  valueTone: 'default' | 'positive' | 'negative' | 'warning' | 'info' | 'special'
}

export const DEMO_INDICADORES: DemoIndicador[] = [
  {
    label: 'Orçamento restante',
    value: 'R$ 84,2M',
    subValue: 'meta: R$ 90M',
    delta: { value: '+6,4%', direction: 'up', tone: 'positive' },
    valueTone: 'positive',
  },
  {
    label: 'Pontuação no campeonato',
    value: '412',
    subValue: 'líder por 24 pts',
    delta: { value: '+18', direction: 'up', tone: 'positive' },
    valueTone: 'info',
  },
  {
    label: 'Desgaste médio do motor',
    value: '32%',
    subValue: 'limite: 60%',
    delta: { value: '+3 pts', direction: 'down', tone: 'negative' },
    valueTone: 'warning',
  },
  {
    label: 'Moral da equipe',
    value: '87',
    subValue: 'média da grade: 74',
    delta: { value: 'estável', direction: 'flat', tone: 'neutral' },
    valueTone: 'special',
  },
]

// Barras de atributo (0–100) de desenvolvimento do carro — valores fictícios.
export const DEMO_CAR_ATTRIBUTES = [
  { label: 'Aerodinâmica', value: 88, tone: 'brand' as const },
  { label: 'Potência', value: 92, tone: 'positive' as const },
  { label: 'Confiabilidade', value: 74, tone: 'warning' as const },
  { label: 'Chassi', value: 81, tone: 'info' as const },
  { label: 'Pit stop', value: 68, tone: 'negative' as const },
]

// Itens de integridade da equipe (painel fictício).
export const DEMO_INTEGRIDADE = [
  { label: 'Chassi #1', value: 96, tone: 'positive' as const },
  { label: 'Chassi #2', value: 88, tone: 'positive' as const },
  { label: 'Unidade de potência A', value: 74, tone: 'warning' as const },
  { label: 'Unidade de potência B', value: 61, tone: 'negative' as const },
  { label: 'Caixa de câmbio', value: 83, tone: 'info' as const },
]
