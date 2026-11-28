/* APEX-REDESIGN-00 — Etapa E: fixtures 100% fictícias da galeria /qa/design-system.
 *
 * REGRA: nenhum dado real de carreira, nenhuma conexão operacional, nenhuma
 * escrita no PocketBase. Ferrari é a equipe de demonstração (pranchas do
 * Grupo 17) — dados inventados para homologação visual. Sem imports de
 * serviços, motor ou regras de negócio.
 */
export type GalleryDriverRow = {
  id: string
  pos: number
  driver: string
  team: string
  code: string
  points: number
  wins: number
  podiums: number
  gap: string
}

export type GalleryConstructorRow = {
  id: string
  pos: number
  team: string
  points: number
  wins: number
  doubles: number
}

export type GalleryFinanceRow = {
  id: string
  item: string
  category: string
  amount: string
  status: 'Confirmado' | 'Pendente' | 'Estornado'
  date: string
}

export type GalleryAdminRow = {
  id: string
  user: string
  role: string
  lastAccess: string
  status: 'Ativo' | 'Suspenso' | 'Convite pendente'
}

export const driverStandings: GalleryDriverRow[] = [
  {
    id: 'd1',
    pos: 1,
    driver: 'A. Ferrante',
    team: 'Scuderia Ferrari',
    code: 'FER',
    points: 268,
    wins: 7,
    podiums: 11,
    gap: '—',
  },
  {
    id: 'd2',
    pos: 2,
    driver: 'L. Marchetti',
    team: 'Scuderia Ferrari',
    code: 'MAR',
    points: 251,
    wins: 5,
    podiums: 12,
    gap: '-17',
  },
  {
    id: 'd3',
    pos: 3,
    driver: 'J. Konnors',
    team: 'Apex Racing',
    code: 'KON',
    points: 219,
    wins: 4,
    podiums: 9,
    gap: '-49',
  },
  {
    id: 'd4',
    pos: 4,
    driver: 'T. Van der Berg',
    team: 'Sprint Works',
    code: 'VDB',
    points: 186,
    wins: 2,
    podiums: 8,
    gap: '-82',
  },
  {
    id: 'd5',
    pos: 5,
    driver: 'R. Okonkwo',
    team: 'Sprint Works',
    code: 'OKO',
    points: 164,
    wins: 1,
    podiums: 6,
    gap: '-104',
  },
  {
    id: 'd6',
    pos: 6,
    driver: 'M. Sasaki',
    team: 'Apex Racing',
    code: 'SAS',
    points: 142,
    wins: 1,
    podiums: 5,
    gap: '-126',
  },
  {
    id: 'd7',
    pos: 7,
    driver: 'P. Duval',
    team: 'Nordic Motors',
    code: 'DUV',
    points: 118,
    wins: 0,
    podiums: 3,
    gap: '-150',
  },
  {
    id: 'd8',
    pos: 8,
    driver: 'C. Ibarra',
    team: 'Nordic Motors',
    code: 'IBA',
    points: 97,
    wins: 0,
    podiums: 2,
    gap: '-171',
  },
]

export const constructorStandings: GalleryConstructorRow[] = [
  { id: 'c1', pos: 1, team: 'Scuderia Ferrari', points: 519, wins: 12, doubles: 6 },
  { id: 'c2', pos: 2, team: 'Apex Racing', points: 361, wins: 5, doubles: 2 },
  { id: 'c3', pos: 3, team: 'Sprint Works', points: 350, wins: 3, doubles: 2 },
  { id: 'c4', pos: 4, team: 'Nordic Motors', points: 215, wins: 0, doubles: 0 },
]

export const financeRows: GalleryFinanceRow[] = [
  {
    id: 'f1',
    item: 'Prêmio de posição — GP Ímola',
    category: 'Receita',
    amount: '+ R$ 4.200.000',
    status: 'Confirmado',
    date: '12/09/2026',
  },
  {
    id: 'f2',
    item: 'Cota de patrocínio — AeroLift',
    category: 'Receita',
    amount: '+ R$ 1.850.000',
    status: 'Pendente',
    date: '14/09/2026',
  },
  {
    id: 'f3',
    item: 'Desenvolvimento de assoalho C2',
    category: 'P&D',
    amount: '- R$ 980.000',
    status: 'Confirmado',
    date: '09/09/2026',
  },
  {
    id: 'f4',
    item: 'Salários de pilotos — quinzena',
    category: 'Folha',
    amount: '- R$ 640.000',
    status: 'Confirmado',
    date: '10/09/2026',
  },
  {
    id: 'f5',
    item: 'Bônus de vitória — contrato #FE-7',
    category: 'Folha',
    amount: '- R$ 210.000',
    status: 'Estornado',
    date: '11/09/2026',
  },
]

export const adminRows: GalleryAdminRow[] = [
  {
    id: 'a1',
    user: 'comissario.vettore',
    role: 'Comissário',
    lastAccess: 'hoje, 09:42',
    status: 'Ativo',
  },
  {
    id: 'a2',
    user: 'admin.marques',
    role: 'Administrador',
    lastAccess: 'ontem, 18:10',
    status: 'Ativo',
  },
  {
    id: 'a3',
    user: 'qa.observador',
    role: 'Observador',
    lastAccess: '12/09/2026',
    status: 'Suspenso',
  },
  {
    id: 'a4',
    user: 'beta.nogueira',
    role: 'Beta tester',
    lastAccess: '—',
    status: 'Convite pendente',
  },
]

export const driverAttributes = [
  { label: 'Ritmo de volta', value: 92, tone: 'brand' as const },
  { label: 'Consistência', value: 88, tone: 'positive' as const },
  { label: 'Ultrapassagem', value: 74, tone: 'info' as const },
  { label: 'Defesa', value: 81, tone: 'special' as const },
  { label: 'Chuva', value: 67, tone: 'warning' as const },
]

export const carIntegrity = [
  { label: 'Motor (PU)', value: 78, tone: 'positive' as const },
  { label: 'Aerodinâmica', value: 61, tone: 'warning' as const },
  { label: 'Câmbio', value: 90, tone: 'positive' as const },
  { label: 'Freios', value: 42, tone: 'negative' as const },
]

/** Mensagens de demonstração para DsToast — disparadas por botão na galeria. */
export const demoToastMessages = {
  info: ['Calendário atualizado', '3 eventos confirmados na próxima janela'],
  success: ['Estratégia salva', 'Plano B aplicado ao stint 3'],
  warning: ['Pneus críticos', 'Degradação projetada acima do limite no stint 2'],
  danger: ['Falha na transmissão', 'Telemetria do carro #16 não recebida'],
  special: ['Acesso beta liberado', 'Recurso de telemetria avançada habilitado'],
}
