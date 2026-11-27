import { assets, getDriverPortrait } from '@/lib/assets'
import { assetsResolver } from '@/services/assetsResolver'
import { canonicalDriversRawData } from './driversData'
import { getRegisteredProceduralDriver } from '@/services/rookieRegistry'

// ==========================================
// 1. MANAGERS & ARQUÉTIPOS (6 Managers)
// ==========================================
export interface ManagerModifier {
  slot: number
  target: string
  value: number
  kind: 'bonus' | 'penalty'
  unit: string
}

export interface ManagerArchetype {
  id: string // mgr_0001 .. mgr_0006
  order: number
  archetypeCode: string
  displayName: string
  role: string
  headlineQuote: string
  profileText: string
  idealFor: [string, string, string]
  signature: string
  imageFileName: string
  image: string
  modifiers: ManagerModifier[]
}

export const managers: ManagerArchetype[] = [
  {
    id: 'mgr_0001',
    order: 1,
    archetypeCode: 'estrategista',
    displayName: 'O Estrategista',
    role: 'team_principal',
    headlineQuote: 'Campeonatos são vencidos antes de o carro entrar na pista.',
    profileText:
      'Analítico, racional e sempre um passo à frente. Sabe ler o jogo, constrói alianças e maximiza cada oportunidade dentro e fora da pista. Transforma planos em resultados.',
    idealFor: [
      'Gosta de planejamento e visão de longo prazo',
      'Valoriza estabilidade e crescimento',
      'Prefere vencer com inteligência',
    ],
    signature: 'Strategy Drives Performance',
    imageFileName: '01-Estrategista.jpg',
    image: assets.manager('01-Estrategista.jpg'),
    modifiers: [
      { slot: 1, target: 'Estratégia', value: 10, kind: 'bonus', unit: 'profile_modifier_points' },
      { slot: 2, target: 'Finanças', value: 8, kind: 'bonus', unit: 'profile_modifier_points' },
      { slot: 3, target: 'Negociação', value: 8, kind: 'bonus', unit: 'profile_modifier_points' },
      {
        slot: 4,
        target: 'Gestão de pessoas',
        value: -5,
        kind: 'penalty',
        unit: 'profile_modifier_points',
      },
    ],
  },
  {
    id: 'mgr_0002',
    order: 2,
    archetypeCode: 'competidor',
    displayName: 'O Competidor',
    role: 'team_principal',
    headlineQuote: 'Performance vem de pressão. Eu gosto de vencer.',
    profileText:
      'Competitivo, direto e intenso. Vive a pressão e transforma rivalidade em resultados. Sabe extrair o máximo das pessoas e não foge de decisões difíceis, mesmo impopulares.',
    idealFor: [
      'Quer brigar por vitórias desde o início',
      'Gosta de um ambiente de alta pressão',
      'Não tem medo de confrontos',
    ],
    signature: 'Pressure Creates Performance',
    imageFileName: '02-Competidor.jpg',
    image: assets.manager('02-Competidor.jpg'),
    modifiers: [
      { slot: 1, target: 'Pilotos', value: 10, kind: 'bonus', unit: 'profile_modifier_points' },
      {
        slot: 2,
        target: 'Desempenho em corrida',
        value: 8,
        kind: 'bonus',
        unit: 'profile_modifier_points',
      },
      {
        slot: 3,
        target: 'Motivação da equipe',
        value: 5,
        kind: 'bonus',
        unit: 'profile_modifier_points',
      },
      {
        slot: 4,
        target: 'Relacionamento político',
        value: -5,
        kind: 'penalty',
        unit: 'profile_modifier_points',
      },
    ],
  },
  {
    id: 'mgr_0003',
    order: 3,
    archetypeCode: 'engenheiro',
    displayName: 'O Engenheiro',
    role: 'team_principal',
    headlineQuote: 'Detalhes fazem a diferença. Performance nasce de método.',
    profileText:
      'Técnico, metódico e orientado por dados. Transforma conhecimento em performance e constrói bases sólidas para o futuro. Procura soluções racionais e longas, mesmo sob pressão.',
    idealFor: [
      'Valoriza análise técnica e dados',
      'Gosta de desenvolver o carro e a equipe',
      'Pensa a longo prazo',
    ],
    signature: 'Engineering Builds Champions',
    imageFileName: '03-Engenheiro.jpg',
    image: assets.manager('03-Engenheiro.jpg'),
    modifiers: [
      {
        slot: 1,
        target: 'Desenvolvimento (P&D)',
        value: 12,
        kind: 'bonus',
        unit: 'profile_modifier_points',
      },
      {
        slot: 2,
        target: 'Unidade de potência',
        value: 10,
        kind: 'bonus',
        unit: 'profile_modifier_points',
      },
      {
        slot: 3,
        target: 'Confiabilidade',
        value: 8,
        kind: 'bonus',
        unit: 'profile_modifier_points',
      },
      {
        slot: 4,
        target: 'Gestão de pilotos',
        value: -5,
        kind: 'penalty',
        unit: 'profile_modifier_points',
      },
    ],
  },
  {
    id: 'mgr_0004',
    order: 4,
    archetypeCode: 'gestor',
    displayName: 'O Gestor',
    role: 'team_principal',
    headlineQuote: 'Grandes resultados vêm de grandes pessoas.',
    profileText:
      'Experiente, pragmático e focado em pessoas. Sabe unir a equipe, manter o ambiente estável e extrair o melhor de cada profissional. Constrói resultados consistentes com disciplina e realismo.',
    idealFor: [
      'Valoriza uma equipe forte e unida',
      'Prefere evolução consistente',
      'Tem paciência e visão de longo prazo',
    ],
    signature: 'People Make Performance',
    imageFileName: '04-Gestor.jpg',
    image: assets.manager('04-Gestor.jpg'),
    modifiers: [
      {
        slot: 1,
        target: 'Gestão de pessoas',
        value: 10,
        kind: 'bonus',
        unit: 'profile_modifier_points',
      },
      {
        slot: 2,
        target: 'Estabilidade da equipe',
        value: 8,
        kind: 'bonus',
        unit: 'profile_modifier_points',
      },
      {
        slot: 3,
        target: 'Desenvolvimento',
        value: 6,
        kind: 'bonus',
        unit: 'profile_modifier_points',
      },
      {
        slot: 4,
        target: 'Tolerância a riscos',
        value: -5,
        kind: 'penalty',
        unit: 'profile_modifier_points',
      },
    ],
  },
  {
    id: 'mgr_0005',
    order: 5,
    archetypeCode: 'empresario',
    displayName: 'O Empresário',
    role: 'team_principal',
    headlineQuote: 'Grandes equipes não apenas competem. Elas constroem oportunidades.',
    profileText:
      'Comercial, comunicativo e visionário. Transforma a equipe em uma marca global, atrai parceiros e abre portas dentro e fora da pista. Acredita que sucesso sustentável vem de boas pessoas, grandes parcerias e uma mentalidade vencedora.',
    idealFor: [
      'Gosta de negociar e criar oportunidades',
      'Valoriza crescimento e visibilidade',
      'Acredita no poder das pessoas e das marcas',
    ],
    signature: 'Business Drives Racing',
    imageFileName: '05-Empresário.jpg',
    image: assets.manager('05-Empresário.jpg'),
    modifiers: [
      {
        slot: 1,
        target: 'Patrocínio e receita',
        value: 12,
        kind: 'bonus',
        unit: 'profile_modifier_points',
      },
      {
        slot: 2,
        target: 'Contratação de talentos',
        value: 8,
        kind: 'bonus',
        unit: 'profile_modifier_points',
      },
      {
        slot: 3,
        target: 'Marketing e exposição',
        value: 8,
        kind: 'bonus',
        unit: 'profile_modifier_points',
      },
      {
        slot: 4,
        target: 'Desenvolvimento técnico',
        value: -5,
        kind: 'penalty',
        unit: 'profile_modifier_points',
      },
    ],
  },
  {
    id: 'mgr_0006',
    order: 6,
    archetypeCode: 'lider',
    displayName: 'A Líder',
    role: 'team_principal',
    headlineQuote: 'Pessoas, parcerias e oportunidades movem o esporte.',
    profileText:
      'Inspiradora, diplomática e focada em resultados sustentáveis. Constrói equipes fortes, atrai parceiros estratégicos e cria um ambiente de confiança e alto desempenho. Acredita no potencial das pessoas e na força das relações para levar a equipe mais longe.',
    idealFor: [
      'Valoriza pessoas e desenvolvimento de talentos',
      'Gosta de construir parcerias e novas oportunidades',
      'Prefere crescimento consistente e de longo prazo',
    ],
    signature: 'Stronger People Faster Teams',
    imageFileName: '06-Lider.jpg',
    image: assets.manager('06-Lider.jpg'),
    modifiers: [
      {
        slot: 1,
        target: 'Talentos e contratações',
        value: 10,
        kind: 'bonus',
        unit: 'profile_modifier_points',
      },
      {
        slot: 2,
        target: 'Patrocínio e receita',
        value: 10,
        kind: 'bonus',
        unit: 'profile_modifier_points',
      },
      {
        slot: 3,
        target: 'Organização e processos',
        value: 6,
        kind: 'bonus',
        unit: 'profile_modifier_points',
      },
      {
        slot: 4,
        target: 'Paciência com resultados',
        value: -5,
        kind: 'penalty',
        unit: 'profile_modifier_points',
      },
    ],
  },
]

// ==========================================
// 2. MOTORES (11 Unidades de Potência)
// ==========================================
export interface Engine {
  id: string // ENG-0001 .. ENG-0011
  nome: string
  pais: string
  codigoPais: string
  potencia: number
  confiabilidade: number
  eficiencia: number
  potencial: number
  custo: 'Baixo' | 'Médio' | 'Alto'
  imagem: string
  notas?: string
}

export const engines: Engine[] = [
  {
    id: 'ENG-0001',
    nome: 'Audi',
    codigoPais: 'DE',
    pais: 'Alemanha',
    potencia: 84,
    confiabilidade: 80,
    eficiencia: 82,
    potencial: 88,
    custo: 'Médio',
    imagem: assets.engine(1),
  },
  {
    id: 'ENG-0002',
    nome: 'Ferrari',
    codigoPais: 'IT',
    pais: 'Itália',
    potencia: 89,
    confiabilidade: 77,
    eficiencia: 79,
    potencial: 85,
    custo: 'Alto',
    imagem: assets.engine(2),
  },
  {
    id: 'ENG-0003',
    nome: 'Ford',
    codigoPais: 'US',
    pais: 'Estados Unidos',
    potencia: 80,
    confiabilidade: 74,
    eficiencia: 78,
    potencial: 79,
    custo: 'Baixo',
    imagem: assets.engine(3),
  },
  {
    id: 'ENG-0004',
    nome: 'Honda',
    codigoPais: 'JP',
    pais: 'Japão',
    potencia: 88,
    confiabilidade: 76,
    eficiencia: 81,
    potencial: 90,
    custo: 'Médio',
    imagem: assets.engine(4),
  },
  {
    id: 'ENG-0005',
    nome: 'Mercedes',
    codigoPais: 'DE',
    pais: 'Alemanha',
    potencia: 86,
    confiabilidade: 88,
    eficiencia: 87,
    potencial: 82,
    custo: 'Alto',
    imagem: assets.engine(5),
  },
  {
    id: 'ENG-0006',
    nome: 'Renault',
    codigoPais: 'FR',
    pais: 'França',
    potencia: 83,
    confiabilidade: 81,
    eficiencia: 82,
    potencial: 84,
    custo: 'Médio',
    imagem: assets.engine(6),
  },
  {
    id: 'ENG-0007',
    nome: 'Toyota',
    codigoPais: 'JP',
    pais: 'Japão',
    potencia: 85,
    confiabilidade: 86,
    eficiencia: 85,
    potencial: 86,
    custo: 'Alto',
    imagem: assets.engine(7),
  },
  {
    id: 'ENG-0008',
    nome: 'Porsche',
    codigoPais: 'DE',
    pais: 'Alemanha',
    potencia: 87,
    confiabilidade: 85,
    eficiencia: 84,
    potencial: 89,
    custo: 'Alto',
    imagem: assets.engine(8),
  },
  {
    id: 'ENG-0009',
    nome: 'BMW',
    codigoPais: 'DE',
    pais: 'Alemanha',
    potencia: 86,
    confiabilidade: 83,
    eficiencia: 81,
    potencial: 85,
    custo: 'Alto',
    imagem: assets.engine(9),
  },
  {
    id: 'ENG-0010',
    nome: 'Lamborghini',
    codigoPais: 'IT',
    pais: 'Itália',
    potencia: 88,
    confiabilidade: 72,
    eficiencia: 77,
    potencial: 92,
    custo: 'Alto',
    imagem: assets.engine(10),
  },
  {
    id: 'ENG-0011',
    nome: 'Peugeot',
    codigoPais: 'FR',
    pais: 'França',
    potencia: 81,
    confiabilidade: 78,
    eficiencia: 80,
    potencial: 83,
    custo: 'Baixo',
    imagem: assets.engine(11),
  },
]

// ==========================================
// 3. ESTRUTURAS (9 Instalações Oficiais)
// ==========================================
export interface Structure {
  id: string
  code: string
  nome: string
  nivel: number
  efeito: string
  imagem: string
}

export const structures: Structure[] = [
  {
    id: 'STR-001',
    code: 'design_center',
    nome: 'Centro de Design',
    nivel: 4,
    efeito: 'Qualidade do projeto básico e integração mecânica',
    imagem: assets.structure(1),
  },
  {
    id: 'STR-002',
    code: 'cfd_cluster',
    nome: 'Cluster de CFD',
    nivel: 4,
    efeito: 'Simulação fluodinâmica computacional e aero preliminar',
    imagem: assets.structure(2),
  },
  {
    id: 'STR-003',
    code: 'wind_tunnel',
    nome: 'Túnel de Vento',
    nivel: 5,
    efeito: 'Validação aerodinâmica e downforce real',
    imagem: assets.structure(3),
  },
  {
    id: 'STR-004',
    code: 'industrial_structure',
    nome: 'Estrutura Industrial',
    nivel: 4,
    efeito: 'Fabricação de componentes compósitos e usinagem',
    imagem: assets.structure(4),
  },
  {
    id: 'STR-005',
    code: 'factory',
    nome: 'Fábrica Principal',
    nivel: 4,
    efeito: 'Ritmo de manufatura e montagem de peças novas',
    imagem: assets.structure(5),
  },
  {
    id: 'STR-006',
    code: 'operations_center',
    nome: 'Centro de Operações de Pista',
    nivel: 3,
    efeito: 'Engenharia remota em tempo real e telemetria',
    imagem: assets.structure(6),
  },
  {
    id: 'STR-007',
    code: 'pit_stop_center',
    nome: 'Centro de Pit Stop',
    nivel: 4,
    efeito: 'Treino de trocas de pneus e tempos de parada',
    imagem: assets.structure(7),
  },
  {
    id: 'STR-008',
    code: 'simulator',
    nome: 'Simulador Dinâmico',
    nivel: 4,
    efeito: 'Preparação do piloto e setup mecânico antes da corrida',
    imagem: assets.structure(8),
  },
  {
    id: 'STR-009',
    code: 'driver_academy',
    nome: 'Academia de Pilotos',
    nivel: 3,
    efeito: 'Scouting e aceleração de jovens talentos',
    imagem: assets.structure(9),
  },
]

// ==========================================
// 4. EQUIPES (33 Construtores + Instalações + Car Baselines)
// ==========================================
export interface TeamFacilities {
  designCenter: number
  cfdCluster: number
  windTunnel: number
  industrialStructure: number
  factory: number
  operationsCenter: number
  pitStopCenter: number
  simulator: number
  driverAcademy: number
}

export interface CarBaseline {
  aeroDownforce: number
  aeroEfficiency: number
  mechanicalGrip: number
  chassisBalance: number
  brakingPerformance: number
  tyrePreservation: number
  thermalManagement: number
  chassisReliability: number
}

export interface Team {
  id: string // team_0001 .. team_0033
  nome: string
  codigo: string
  pais: string
  codigoPais: string
  corPrimaria: string
  corSecundaria: string
  imagem: string
  emblema: string
  engineId?: string
  facilities: TeamFacilities
  carBaseline: CarBaseline
}

const teamsRaw: Array<{
  id: string
  nome: string
  code: string
  pais: string
  countryCode: string
  primaryHex: string
  secondaryHex: string
  assetIdx: number
  fac: [number, number, number, number, number, number, number, number, number]
  car: [number, number, number, number, number, number, number, number]
}> = [
  {
    id: 'team_0001',
    nome: 'Mercedes',
    code: 'MER',
    pais: 'Alemanha',
    countryCode: 'DE',
    primaryHex: '#00D2BE',
    secondaryHex: '#000000',
    assetIdx: 19,
    fac: [5, 5, 5, 5, 5, 5, 4, 5, 4],
    car: [90, 89, 88, 90, 89, 87, 88, 92],
  },
  {
    id: 'team_0002',
    nome: 'McLaren',
    code: 'MCL',
    pais: 'Reino Unido',
    countryCode: 'GB',
    primaryHex: '#FF8000',
    secondaryHex: '#1A1A1A',
    assetIdx: 18,
    fac: [5, 5, 5, 4, 4, 4, 4, 5, 4],
    car: [92, 91, 90, 89, 90, 88, 89, 90],
  },
  {
    id: 'team_0003',
    nome: 'Ferrari',
    code: 'FER',
    pais: 'Itália',
    countryCode: 'IT',
    primaryHex: '#E8002D',
    secondaryHex: '#1E1E1E',
    assetIdx: 11,
    fac: [5, 5, 5, 5, 5, 4, 4, 5, 5],
    car: [91, 90, 89, 91, 89, 89, 87, 89],
  },
  {
    id: 'team_0004',
    nome: 'Red Bull Racing',
    code: 'RBR',
    pais: 'Áustria',
    countryCode: 'AT',
    primaryHex: '#3671C6',
    secondaryHex: '#141E30',
    assetIdx: 23,
    fac: [5, 5, 5, 5, 5, 5, 5, 5, 5],
    car: [92, 92, 91, 92, 91, 90, 89, 91],
  },
  {
    id: 'team_0005',
    nome: 'Aston Martin',
    code: 'AMR',
    pais: 'Reino Unido',
    countryCode: 'GB',
    primaryHex: '#075246',
    secondaryHex: '#C4D531',
    assetIdx: 5,
    fac: [4, 4, 5, 5, 4, 4, 4, 4, 4],
    car: [84, 81, 83, 82, 85, 81, 83, 85],
  },
  {
    id: 'team_0006',
    nome: 'Audi',
    code: 'AUD',
    pais: 'Alemanha',
    countryCode: 'DE',
    primaryHex: '#D4D6D8',
    secondaryHex: '#D82932',
    assetIdx: 6,
    fac: [4, 4, 4, 4, 4, 3, 3, 4, 3],
    car: [77, 80, 76, 78, 78, 79, 86, 78],
  },
  {
    id: 'team_0007',
    nome: 'Williams',
    code: 'WIL',
    pais: 'Reino Unido',
    countryCode: 'GB',
    primaryHex: '#17469D',
    secondaryHex: '#F4F5F8',
    assetIdx: 28,
    fac: [3, 3, 3, 3, 3, 3, 3, 3, 3],
    car: [78, 83, 73, 76, 78, 75, 80, 79],
  },
  {
    id: 'team_0008',
    nome: 'Racing Bulls',
    code: 'RBU',
    pais: 'Itália',
    countryCode: 'IT',
    primaryHex: '#F3F3F4',
    secondaryHex: '#183B9A',
    assetIdx: 22,
    fac: [3, 3, 3, 3, 3, 4, 4, 3, 4],
    car: [79, 79, 81, 80, 78, 80, 79, 82],
  },
  {
    id: 'team_0009',
    nome: 'Haas',
    code: 'HAA',
    pais: 'Estados Unidos',
    countryCode: 'US',
    primaryHex: '#F3F4F5',
    secondaryHex: '#D62232',
    assetIdx: 13,
    fac: [2, 2, 2, 2, 3, 3, 3, 2, 2],
    car: [74, 75, 72, 71, 76, 70, 75, 75],
  },
  {
    id: 'team_0010',
    nome: 'Alpine',
    code: 'ALP',
    pais: 'França',
    countryCode: 'FR',
    primaryHex: '#1574C8',
    secondaryHex: '#E879BD',
    assetIdx: 3,
    fac: [4, 4, 3, 4, 4, 3, 3, 4, 4],
    car: [78, 78, 77, 79, 78, 74, 78, 76],
  },
  {
    id: 'team_0011',
    nome: 'Cadillac',
    code: 'CAD',
    pais: 'Estados Unidos',
    countryCode: 'US',
    primaryHex: '#EEEFF1',
    secondaryHex: '#1C1F25',
    assetIdx: 9,
    fac: [3, 3, 3, 4, 4, 2, 2, 3, 2],
    car: [72, 77, 71, 72, 74, 71, 80, 74],
  },
  {
    id: 'team_0012',
    nome: 'Porsche',
    code: 'POR',
    pais: 'Alemanha',
    countryCode: 'DE',
    primaryHex: '#F0F1F3',
    secondaryHex: '#CF242D',
    assetIdx: 21,
    fac: [4, 4, 4, 5, 5, 3, 3, 4, 3],
    car: [84, 86, 82, 84, 85, 87, 88, 85],
  },
  {
    id: 'team_0013',
    nome: 'Honda',
    code: 'HON',
    pais: 'Japão',
    countryCode: 'JP',
    primaryHex: '#ECEDEE',
    secondaryHex: '#CE1D29',
    assetIdx: 14,
    fac: [3, 4, 4, 4, 4, 3, 3, 4, 3],
    car: [81, 79, 80, 80, 82, 79, 87, 83],
  },
  {
    id: 'team_0014',
    nome: 'Lamborghini',
    code: 'LAM',
    pais: 'Itália',
    countryCode: 'IT',
    primaryHex: '#111318',
    secondaryHex: '#E7BC12',
    assetIdx: 16,
    fac: [3, 3, 3, 4, 4, 2, 2, 3, 2],
    car: [76, 77, 74, 74, 78, 72, 79, 75],
  },
  {
    id: 'team_0015',
    nome: 'Andretti',
    code: 'AND',
    pais: 'Estados Unidos',
    countryCode: 'US',
    primaryHex: '#F3F4F7',
    secondaryHex: '#1B3763',
    assetIdx: 4,
    fac: [3, 3, 3, 3, 3, 4, 4, 3, 3],
    car: [77, 78, 81, 79, 77, 80, 78, 82],
  },
  {
    id: 'team_0016',
    nome: 'BYD',
    code: 'BYD',
    pais: 'China',
    countryCode: 'CN',
    primaryHex: '#F1F2F4',
    secondaryHex: '#D72533',
    assetIdx: 8,
    fac: [2, 2, 2, 5, 5, 2, 2, 3, 2],
    car: [69, 74, 69, 72, 70, 73, 85, 72],
  },
  {
    id: 'team_0017',
    nome: 'Penske',
    code: 'PEN',
    pais: 'Estados Unidos',
    countryCode: 'US',
    primaryHex: '#F3F3F4',
    secondaryHex: '#CE2734',
    assetIdx: 20,
    fac: [3, 3, 3, 4, 4, 5, 5, 3, 4],
    car: [82, 81, 86, 83, 85, 88, 85, 89],
  },
  {
    id: 'team_0018',
    nome: 'Lotus',
    code: 'LOT',
    pais: 'Reino Unido',
    countryCode: 'GB',
    primaryHex: '#171717',
    secondaryHex: '#C9A45A',
    assetIdx: 17,
    fac: [3, 3, 3, 3, 3, 3, 3, 3, 3],
    car: [77, 78, 79, 78, 78, 76, 75, 78],
  },
  {
    id: 'team_0019',
    nome: 'Toyota',
    code: 'TOY',
    pais: 'Japão',
    countryCode: 'JP',
    primaryHex: '#F5F5F5',
    secondaryHex: '#E52230',
    assetIdx: 27,
    fac: [4, 4, 4, 5, 5, 3, 3, 4, 4],
    car: [83, 84, 82, 83, 84, 87, 88, 87],
  },
  {
    id: 'team_0020',
    nome: 'Benetton',
    code: 'BEN',
    pais: 'Itália',
    countryCode: 'IT',
    primaryHex: '#E8CD31',
    secondaryHex: '#0A8A58',
    assetIdx: 7,
    fac: [3, 3, 3, 3, 3, 3, 3, 3, 3],
    car: [77, 76, 78, 80, 76, 77, 77, 80],
  },
  {
    id: 'team_0021',
    nome: 'Copersucar',
    code: 'COP',
    pais: 'Brasil',
    countryCode: 'BR',
    primaryHex: '#F2F3F4',
    secondaryHex: '#185790',
    assetIdx: 10,
    fac: [2, 2, 2, 2, 2, 2, 2, 2, 2],
    car: [61, 64, 66, 63, 65, 61, 65, 65],
  },
  {
    id: 'team_0022',
    nome: 'Alfa Romeo',
    code: 'ALF',
    pais: 'Itália',
    countryCode: 'IT',
    primaryHex: '#8C1831',
    secondaryHex: '#F2F2F2',
    assetIdx: 1,
    fac: [3, 3, 3, 3, 3, 3, 3, 3, 3],
    car: [76, 79, 77, 76, 78, 75, 79, 76],
  },
  {
    id: 'team_0023',
    nome: 'AlphaTauri',
    code: 'ATU',
    pais: 'Itália',
    countryCode: 'IT',
    primaryHex: '#17233B',
    secondaryHex: '#F1F3F7',
    assetIdx: 2,
    fac: [3, 3, 3, 3, 3, 4, 4, 3, 4],
    car: [78, 79, 80, 78, 80, 79, 79, 81],
  },
  {
    id: 'team_0024',
    nome: 'Fittipaldi',
    code: 'FIT',
    pais: 'Brasil',
    countryCode: 'BR',
    primaryHex: '#E1B822',
    secondaryHex: '#171718',
    assetIdx: 12,
    fac: [2, 2, 2, 2, 2, 2, 2, 2, 2],
    car: [62, 63, 65, 64, 65, 62, 67, 66],
  },
  {
    id: 'team_0025',
    nome: 'Jordan',
    code: 'JOR',
    pais: 'Irlanda',
    countryCode: 'IE',
    primaryHex: '#0D7448',
    secondaryHex: '#E6C611',
    assetIdx: 15,
    fac: [3, 2, 2, 2, 2, 3, 3, 2, 2],
    car: [66, 67, 70, 68, 72, 69, 72, 73],
  },
  {
    id: 'team_0026',
    nome: 'Renault',
    code: 'REN',
    pais: 'França',
    countryCode: 'FR',
    primaryHex: '#E8BB10',
    secondaryHex: '#181818',
    assetIdx: 24,
    fac: [4, 4, 4, 4, 4, 3, 3, 4, 4],
    car: [81, 82, 80, 82, 80, 79, 84, 82],
  },
  {
    id: 'team_0027',
    nome: 'Sauber',
    code: 'SAU',
    pais: 'Suíça',
    countryCode: 'CH',
    primaryHex: '#25CF37',
    secondaryHex: '#121714',
    assetIdx: 25,
    fac: [3, 3, 3, 3, 3, 3, 3, 3, 3],
    car: [73, 74, 72, 74, 75, 76, 78, 75],
  },
  {
    id: 'team_0028',
    nome: 'Toleman',
    code: 'TOL',
    pais: 'Reino Unido',
    countryCode: 'GB',
    primaryHex: '#F1F2F4',
    secondaryHex: '#192B4C',
    assetIdx: 26,
    fac: [2, 2, 2, 2, 2, 2, 2, 2, 2],
    car: [63, 65, 67, 63, 67, 64, 67, 66],
  },
  {
    id: 'team_0029',
    nome: 'Gurgel Racing',
    code: 'GUR',
    pais: 'Brasil',
    countryCode: 'BR',
    primaryHex: '#E8770A',
    secondaryHex: '#191C1F',
    assetIdx: 29,
    fac: [3, 4, 3, 3, 3, 3, 3, 3, 2],
    car: [74, 74, 78, 77, 77, 79, 75, 77],
  },
  {
    id: 'team_0030',
    nome: 'Hotwells GP',
    code: 'HOT',
    pais: 'Estados Unidos',
    countryCode: 'US',
    primaryHex: '#8E1FCA',
    secondaryHex: '#111219',
    assetIdx: 30,
    fac: [4, 3, 3, 3, 3, 2, 2, 4, 3],
    car: [80, 77, 75, 77, 76, 73, 77, 75],
  },
  {
    id: 'team_0031',
    nome: 'De Tomaso Corse',
    code: 'DTC',
    pais: 'Itália',
    countryCode: 'IT',
    primaryHex: '#E52632',
    secondaryHex: '#1D1C21',
    assetIdx: 31,
    fac: [3, 3, 4, 3, 3, 4, 3, 3, 3],
    car: [77, 76, 80, 79, 82, 74, 77, 79],
  },
  {
    id: 'team_0032',
    nome: 'Lotec Racing',
    code: 'LTC',
    pais: 'Alemanha',
    countryCode: 'DE',
    primaryHex: '#0E5744',
    secondaryHex: '#D5B14B',
    assetIdx: 32,
    fac: [3, 3, 3, 4, 4, 3, 4, 3, 3],
    car: [79, 83, 76, 80, 80, 77, 80, 81],
  },
  {
    id: 'team_0033',
    nome: 'Venturi Motorsport',
    code: 'VEN',
    pais: 'Mônaco',
    countryCode: 'MC',
    primaryHex: '#1D63D5',
    secondaryHex: '#151924',
    assetIdx: 33,
    fac: [3, 3, 3, 3, 3, 3, 3, 3, 3],
    car: [76, 81, 74, 75, 76, 78, 86, 75],
  },
]

export const CANONICAL_TEAM_ENGINES: Record<string, string> = {
  team_0001: 'ENG-0005', // Mercedes -> Mercedes
  team_0002: 'ENG-0005', // McLaren -> Mercedes
  team_0003: 'ENG-0002', // Ferrari -> Ferrari
  team_0004: 'ENG-0003', // Red Bull Racing -> Ford
  team_0005: 'ENG-0004', // Aston Martin -> Honda
  team_0006: 'ENG-0001', // Audi -> Audi
  team_0007: 'ENG-0005', // Williams -> Mercedes
  team_0008: 'ENG-0003', // Racing Bulls -> Ford
  team_0009: 'ENG-0002', // Haas -> Ferrari
  team_0010: 'ENG-0006', // Alpine -> Renault
  team_0011: 'ENG-0002', // Cadillac -> Ferrari
  team_0012: 'ENG-0008', // Porsche -> Porsche
  team_0013: 'ENG-0004', // Honda -> Honda
  team_0014: 'ENG-0010', // Lamborghini -> Lamborghini
  team_0015: 'ENG-0006', // Andretti -> Renault
  team_0019: 'ENG-0007', // Toyota -> Toyota
  team_0020: 'ENG-0006', // Benetton -> Renault
  team_0022: 'ENG-0002', // Alfa Romeo -> Ferrari
  team_0023: 'ENG-0004', // AlphaTauri -> Honda
  team_0025: 'ENG-0004', // Jordan -> Honda
  team_0026: 'ENG-0006', // Renault -> Renault
  team_0027: 'ENG-0002', // Sauber -> Ferrari
}

export const teams: Team[] = teamsRaw.map((t) => ({
  id: t.id,
  nome: t.nome,
  codigo: t.code,
  pais: t.pais,
  codigoPais: t.countryCode,
  corPrimaria: t.primaryHex,
  corSecundaria: t.secondaryHex,
  imagem: assetsResolver.teamCar(t.id),
  emblema: assetsResolver.teamEmblem(t.id),
  engineId: CANONICAL_TEAM_ENGINES[t.id],
  facilities: {
    designCenter: t.fac[0],
    cfdCluster: t.fac[1],
    windTunnel: t.fac[2],
    industrialStructure: t.fac[3],
    factory: t.fac[4],
    operationsCenter: t.fac[5],
    pitStopCenter: t.fac[6],
    simulator: t.fac[7],
    driverAcademy: t.fac[8],
  },
  carBaseline: {
    aeroDownforce: t.car[0],
    aeroEfficiency: t.car[1],
    mechanicalGrip: t.car[2],
    chassisBalance: t.car[3],
    brakingPerformance: t.car[4],
    tyrePreservation: t.car[5],
    thermalManagement: t.car[6],
    chassisReliability: t.car[7],
  },
}))

// ==========================================
// 5. CIRCUITOS (43 Traçados Detalhados)
// ==========================================
export interface Circuit {
  id: string // CIR-0001 .. CIR-0043
  trackIndex: number
  nome: string
  pais: string
  codigoPais: string
  cidade: string
  extensaoKm: number
  voltas: number
  tipo: string
  sentidoCorrida: 'horario' | 'anti-horario' | 'misto'
  perdaPitStopS: number
  tempoVoltaRefS: number
  altitudeM: number
  active: boolean // True = 41 ativos para calendários; False = 2 inativos (CIR-0033 Adelaide, CIR-0041 Brasília)
  imagem: string
  svgPath: string
  observacoes: string
  /** WEATHER-TYRE-02: Probabilidade canônica de ocorrência de chuva no circuito (0 a 100%) */
  rain_probability?: number
}

export const circuitsRaw: Array<
  [
    number,
    string,
    string,
    string,
    string,
    number,
    number,
    string,
    'horario' | 'anti-horario' | 'misto',
    number,
    number,
    number,
    string,
  ]
> = [
  [
    1,
    'Albert Park Circuit',
    'Austrália',
    'AU',
    'Melbourne',
    5.278,
    58,
    'Urbano',
    'horario',
    19,
    79.8,
    10,
    'Circuito de parque com asfalto liso; aderência evolui ao longo do fim de semana.',
  ],
  [
    2,
    'Shanghai International Circuit',
    'China',
    'CN',
    'Xangai',
    5.451,
    56,
    'Permanente',
    'horario',
    23,
    92.2,
    14,
    'Curvas 1-2 em espiral desgastam pneu dianteiro esquerdo; reta oposta longa.',
  ],
  [
    3,
    'Suzuka International Racing Course',
    'Japão',
    'JP',
    'Suzuka',
    5.807,
    53,
    'Permanente',
    'misto',
    22,
    91.0,
    60,
    'Traçado em oito com viaduto; sequência de esses de altíssima exigência lateral.',
  ],
  [
    4,
    'Bahrain International Circuit',
    'Bahrein',
    'BH',
    'Sakhir',
    5.412,
    57,
    'Permanente',
    'horario',
    23,
    91.4,
    -16,
    'Asfalto muito abrasivo; frenagens fortes e corrida noturna com queda de temperatura.',
  ],
  [
    5,
    'Jeddah Corniche Circuit',
    'Arábia Saudita',
    'SA',
    'Jeddah',
    6.174,
    50,
    'Urbano',
    'anti-horario',
    20,
    90.7,
    12,
    'Circuito de rua veloz com muros colados; alta probabilidade de safety car.',
  ],
  [
    6,
    'Miami International Autodrome',
    'Estados Unidos',
    'US',
    'Miami Gardens',
    5.412,
    57,
    'Misto',
    'anti-horario',
    20,
    89.7,
    1,
    'Temporário no Hard Rock Stadium; calor elevado e asfalto com evolução rápida.',
  ],
  [
    7,
    'Circuit Gilles-Villeneuve',
    'Canadá',
    'CA',
    'Montreal',
    4.361,
    70,
    'Misto',
    'horario',
    18,
    73.1,
    13,
    'Retas e chicanes com frenagens intensas; Muro dos Campeões na reta principal.',
  ],
  [
    8,
    'Circuit de Monaco',
    'Mônaco',
    'MC',
    'Mônaco',
    3.337,
    78,
    'Urbano',
    'horario',
    20,
    72.9,
    47,
    'Ultrapassagem quase impossível; posição de classificação decisiva; menor velocidade média.',
  ],
  [
    9,
    'Circuit de Barcelona-Catalunya',
    'Espanha',
    'ES',
    'Montmeló',
    4.657,
    66,
    'Permanente',
    'horario',
    22,
    76.3,
    165,
    'Curvas médias e rápidas; referência clássica de eficiência aerodinâmica.',
  ],
  [
    10,
    'Madring',
    'Espanha',
    'ES',
    'Madri',
    5.414,
    56,
    'Misto',
    'horario',
    21,
    84.0,
    646,
    'Traçado misto com trechos urbanos no IFEMA e curva inclinada La Monumental.',
  ],
  [
    11,
    'Red Bull Ring',
    'Áustria',
    'AT',
    'Spielberg',
    4.326,
    71,
    'Permanente',
    'horario',
    20,
    65.6,
    721,
    'Volta curta com aclives acentuados e três pontos fortes de frenagem.',
  ],
  [
    12,
    'Silverstone Circuit',
    'Reino Unido',
    'GB',
    'Silverstone',
    5.891,
    52,
    'Permanente',
    'horario',
    20,
    87.1,
    196,
    'Complexo veloz Maggotts-Becketts com extrema carga lateral e clima britânico instável.',
  ],
  [
    13,
    'Circuit de Spa-Francorchamps',
    'Bélgica',
    'BE',
    'Stavelot',
    7.004,
    44,
    'Permanente',
    'horario',
    22,
    104.7,
    470,
    'Mais longo do ano; lendária Eau Rouge/Raidillon e clima imprevisível nas Ardenas.',
  ],
  [
    14,
    'Hungaroring',
    'Hungria',
    'HU',
    'Mogyoród',
    4.381,
    70,
    'Permanente',
    'horario',
    21,
    76.6,
    264,
    'Circuito travado estilo kartódromo; exige máximo downforce e gestão de pneus no calor.',
  ],
  [
    15,
    'Circuit Zandvoort',
    'Países Baixos',
    'NL',
    'Zandvoort',
    4.259,
    72,
    'Permanente',
    'horario',
    21,
    71.0,
    15,
    'Dunas litorâneas com curvas inclinadas acentuadas; vento e areia constantes.',
  ],
  [
    16,
    'Autodromo Nazionale Monza',
    'Itália',
    'IT',
    'Monza',
    5.793,
    53,
    'Permanente',
    'horario',
    24,
    80.5,
    183,
    'O Templo da Velocidade; menor arrasto da temporada e freadas violentas.',
  ],
  [
    17,
    'Baku City Circuit',
    'Azerbaijão',
    'AZ',
    'Baku',
    6.003,
    51,
    'Urbano',
    'anti-horario',
    21,
    101.6,
    -20,
    'Maior reta do calendário mesclada ao trecho medieval apertado do castelo.',
  ],
  [
    18,
    'Marina Bay Street Circuit',
    'Singapura',
    'SG',
    'Singapura',
    4.94,
    62,
    'Urbano',
    'anti-horario',
    28,
    96.0,
    15,
    'Corrida noturna com calor e umidade extremos; alta exigência física e mental.',
  ],
  [
    19,
    'Circuit of the Americas',
    'Estados Unidos',
    'US',
    'Austin',
    5.513,
    56,
    'Permanente',
    'anti-horario',
    20,
    94.0,
    161,
    'Subida íngreme na Curva 1 seguida por sequência inspirada em Silverstone e Hockenheim.',
  ],
  [
    20,
    'Autódromo Hermanos Rodríguez',
    'México',
    'MX',
    'Cidade do México',
    4.304,
    71,
    'Permanente',
    'horario',
    22,
    77.8,
    2227,
    'Altitude extrema de 2200m; ar rarefeito reduz arrasto e refrigeração dos motores.',
  ],
  [
    21,
    'Autódromo de Interlagos',
    'Brasil',
    'BR',
    'São Paulo',
    4.309,
    71,
    'Permanente',
    'anti-horario',
    21,
    70.6,
    786,
    'Sentido anti-horário com S do Senna, Junção e clima paulistano dinâmico.',
  ],
  [
    22,
    'Las Vegas Strip Circuit',
    'Estados Unidos',
    'US',
    'Las Vegas',
    6.201,
    50,
    'Urbano',
    'anti-horario',
    20,
    93.0,
    610,
    'Avenida Las Vegas Strip à noite; temperaturas frias exigem aquecimento de pneus rápido.',
  ],
  [
    23,
    'Lusail International Circuit',
    'Catar',
    'QA',
    'Lusail',
    5.419,
    57,
    'Permanente',
    'horario',
    24,
    83.5,
    12,
    'Curvas velozes encadeadas que exigem tremenda carga nos pneus sob holofotes.',
  ],
  [
    24,
    'Yas Marina Circuit',
    'Emirados Árabes',
    'AE',
    'Abu Dhabi',
    5.281,
    58,
    'Permanente',
    'anti-horario',
    22,
    83.8,
    11,
    'Encerramento em transição do entardecer para noite; setor 3 técnico no hotel.',
  ],
  [
    25,
    'Autodromo Internazionale Enzo e Dino Ferrari',
    'Itália',
    'IT',
    'Imola',
    4.909,
    63,
    'Permanente',
    'anti-horario',
    28,
    75.5,
    47,
    'Sentido anti-horário; pista estreita com zebras altas; pit lane longo.',
  ],
  [
    26,
    'Autódromo Internacional do Algarve',
    'Portugal',
    'PT',
    'Portimão',
    4.653,
    66,
    'Permanente',
    'horario',
    21,
    78.8,
    44,
    'Grande variação de elevação e curvas cegas em relevo ondulado.',
  ],
  [
    27,
    'Istanbul Park',
    'Turquia',
    'TR',
    'Istambul',
    5.338,
    58,
    'Permanente',
    'anti-horario',
    21,
    84.8,
    150,
    'Curva 8 longa com múltiplos ápices e carga lateral muito alta; sentido anti-horário.',
  ],
  [
    28,
    'Sepang International Circuit',
    'Malásia',
    'MY',
    'Sepang',
    5.543,
    56,
    'Permanente',
    'horario',
    22,
    94.2,
    39,
    'Calor e umidade elevados; risco de chuva forte à tarde; duas retas longas.',
  ],
  [
    29,
    'Nürburgring (GP-Strecke)',
    'Alemanha',
    'DE',
    'Nürburg',
    5.148,
    60,
    'Permanente',
    'horario',
    21,
    88.1,
    627,
    'Clima frio e instável nas montanhas Eifel; temperatura de pista baixa.',
  ],
  [
    30,
    'Hockenheimring',
    'Alemanha',
    'DE',
    'Hockenheim',
    4.574,
    67,
    'Permanente',
    'horario',
    21,
    73.8,
    148,
    'Hairpin e Motodrom; trecho de estádio com arquibancadas.',
  ],
  [
    31,
    'Circuit Paul Ricard',
    'França',
    'FR',
    'Le Castellet',
    5.842,
    53,
    'Permanente',
    'horario',
    21,
    92.7,
    408,
    'Áreas de escape amplas pintadas; reta Mistral interrompida por chicane nesta configuração.',
  ],
  [
    32,
    'Circuit de Nevers Magny-Cours',
    'França',
    'FR',
    'Magny-Cours',
    4.412,
    70,
    'Permanente',
    'horario',
    21,
    75.0,
    230,
    'Asfalto liso; hairpin Adelaide após reta longa.',
  ],
  [
    33,
    'Adelaide Street Circuit',
    'Austrália',
    'AU',
    'Adelaide',
    3.78,
    81,
    'Urbano',
    'horario',
    20,
    73.0,
    50,
    'Circuito de rua do GP da Austrália 1985–1995: Senna Chicane e Victoria Park (Inativo no calendário oficial).',
  ],
  [
    34,
    'Circuito do Estoril',
    'Portugal',
    'PT',
    'Estoril',
    4.182,
    73,
    'Permanente',
    'horario',
    21,
    74.5,
    80,
    'Configuração moderna com a desafiadora curva Parabólica Ayrton Senna.',
  ],
  [
    35,
    'Kyalami Grand Prix Circuit',
    'África do Sul',
    'ZA',
    'Midrand',
    4.529,
    68,
    'Permanente',
    'anti-horario',
    21,
    77.0,
    1753,
    'Alta altitude no planalto sul-africano e traçado moderno desafiador.',
  ],
  [
    36,
    'Circuito de Jerez – Ángel Nieto',
    'Espanha',
    'ES',
    'Jerez de la Frontera',
    4.428,
    69,
    'Permanente',
    'horario',
    20,
    76.0,
    45,
    'Destino clássico de testes com curva Crivillé sem chicane.',
  ],
  [
    37,
    'Autodromo Internazionale del Mugello',
    'Itália',
    'IT',
    'Scarperia e San Piero',
    5.245,
    59,
    'Permanente',
    'horario',
    21,
    78.8,
    292,
    'Grande variação de elevação e curvas de alta velocidade Arrabbiata.',
  ],
  [
    38,
    'Indianapolis Motor Speedway (misto)',
    'Estados Unidos',
    'US',
    'Speedway',
    4.192,
    73,
    'Permanente',
    'horario',
    22,
    71.0,
    219,
    'Curva oval inclinada icônica integrada ao miolo técnico interno F1.',
  ],
  [
    39,
    'Fuji Speedway',
    'Japão',
    'JP',
    'Oyama',
    4.563,
    67,
    'Permanente',
    'horario',
    22,
    78.0,
    580,
    'Reta principal de 1,5 km aos pés do Monte Fuji com setor final sinuoso.',
  ],
  [
    40,
    'Autódromo Internacional Nelson Piquet (Jacarepaguá)',
    'Brasil',
    'BR',
    'Rio de Janeiro',
    5.031,
    61,
    'Permanente',
    'anti-horario',
    21,
    87.0,
    3,
    'Saudoso autódromo carioca plano e desafiador sob o calor da Guanabara.',
  ],
  [
    41,
    'Autódromo Internacional Nelson Piquet (Brasília)',
    'Brasil',
    'BR',
    'Brasília',
    5.384,
    57,
    'Permanente',
    'horario',
    21,
    88.0,
    1100,
    'Traçado 2025 reaberto no planalto central com chicane (Inativo no calendário oficial).',
  ],
  [
    42,
    'Autódromo Internacional Ayrton Senna (Goiânia)',
    'Brasil',
    'BR',
    'Goiânia',
    3.835,
    78,
    'Permanente',
    'horario',
    20,
    75.0,
    740,
    'Traçado principal com reta longa e curvas técnicas no Centro-Oeste.',
  ],
  [
    43,
    'Sochi Autodrom',
    'Rússia',
    'RU',
    'Sochi',
    5.848,
    53,
    'Misto',
    'horario',
    22,
    95.8,
    23,
    'Traçado no parque olímpico com asfalto de baixa abrasividade.',
  ],
]

import {
  CIRCUIT_RAIN_PROBABILITY_TABLE,
  getCircuitRainProbability,
} from '../services/weatherTyreService'

export const circuits: Circuit[] = circuitsRaw.map((c) => {
  const id = `CIR-${String(c[0]).padStart(4, '0')}`
  // Regra canônica QA-GESTAO-05B: Adelaide (CIR-0033) e Brasília (CIR-0041) são inativos (active=false)
  const isActive = id !== 'CIR-0033' && id !== 'CIR-0041'
  const rain_probability = CIRCUIT_RAIN_PROBABILITY_TABLE[id] ?? getCircuitRainProbability(c[1])

  return {
    id,
    trackIndex: c[0],
    nome: c[1],
    pais: c[2],
    codigoPais: c[3],
    cidade: c[4],
    extensaoKm: c[5],
    voltas: c[6],
    tipo: c[7],
    sentidoCorrida: c[8],
    perdaPitStopS: c[9],
    tempoVoltaRefS: c[10],
    altitudeM: c[11],
    active: isActive,
    imagem: assets.circuit(c[0]),
    svgPath: assets.circuit(c[0]),
    observacoes: c[12],
    rain_probability,
  }
})

/**
 * Filtro canônico de circuitos ativos disponíveis para novos calendários (41 circuitos).
 * Adelaide (CIR-0033) e Brasília (CIR-0041) são preservados no catálogo geral (43),
 * mas excluídos de seletores e criação de novas temporadas.
 */
export const activeCircuits: Circuit[] = circuits.filter((c) => c.active)

export function getCircuitById(id: string): Circuit | undefined {
  return circuits.find((c) => c.id === id)
}

export function isCircuitActiveForCalendar(id: string): boolean {
  const found = getCircuitById(id)
  return !!found?.active
}

// ==========================================
// 6. PILOTOS (188 Pilotos com 17 Atributos do CSV)
// ==========================================
export interface DriverAttributes {
  qualifyingPace: number
  racePace: number
  consistency: number
  starts: number
  overtaking: number
  defending: number
  wetWeather: number
  tyreManagement: number
  adaptability: number
  technicalFeedback: number
  pressureControl: number
  teamwork: number
  // Regra canônica: potencial_max oculto na camada de gestão direta
  potentialMax: number
  developmentRate: number
  personality: 'equilibrado' | 'analitico' | 'competitivo' | 'agressivo' | 'disciplinado'
}

export interface Driver {
  id: string // pil_0001 .. pil_0188
  displayIndex: number
  nome: string
  primeiroNome: string
  sobrenome: string
  sigla: string
  pais: string
  codigoPais: string
  equipe: string
  numeroPreferido?: number
  dataNascimento?: string
  overall: number
  ritmo: number
  consistencia: number
  ultrapassagem: number
  imagem: string
  atributos: DriverAttributes
}

/*
  {
    id: 'pil_0118',
    name: 'Joshua Dürksen',
    first: 'Joshua',
    last: 'Dürksen',
    short: 'DUR',
    nat: 'PY',
    birth: '2003-10-27',
    num: 24,
    attrs: [74, 74, 70, 67, 73, 68, 70, 70, 71, 62, 66, 68, 83, 85, 'equilibrado'],
  },
  {
    id: 'pil_0119',
    name: 'Richard Verschoor',
    first: 'Richard',
    last: 'Verschoor',
    short: 'VER',
    nat: 'NL',
    birth: '2000-12-16',
    num: 14,
    attrs: [74, 82, 84, 81, 82, 83, 75, 86, 85, 81, 81, 83, 88, 72, 'equilibrado'],
  },
  {
    id: 'pil_0120',
    name: 'Ritomo Miyata',
    first: 'Ritomo',
    last: 'Miyata',
    short: 'MIY',
    nat: 'JP',
    birth: '1999-08-10',
    num: 6,
    attrs: [79, 80, 81, 79, 81, 81, 76, 79, 76, 72, 79, 75, 92, 88, 'equilibrado'],
  },
  {
    id: 'pil_0121',
    name: 'Juan Manuel Correa',
    first: 'Juan Manuel',
    last: 'Correa',
    short: 'COR',
    nat: 'US',
    birth: '1999-08-09',
    num: 8,
    attrs: [74, 78, 78, 72, 80, 79, 72, 75, 78, 66, 77, 74, 88, 87, 'equilibrado'],
  },
  {
    id: 'pil_0122',
    name: "Zak O'Sullivan",
    first: 'Zak',
    last: "O'Sullivan",
    short: 'OSU',
    nat: 'GB',
    birth: '2005-02-06',
    num: 17,
    attrs: [76, 72, 70, 76, 75, 72, 70, 72, 69, 69, 70, 69, 80, 76, 'equilibrado'],
  },
  {
    id: 'pil_0123',
    name: 'Rafael Villagómez',
    first: 'Rafael',
    last: 'Villagómez',
    short: 'VIL',
    nat: 'MX',
    birth: '2001-11-10',
    num: 25,
    attrs: [72, 72, 69, 71, 67, 72, 71, 68, 72, 63, 70, 69, 82, 83, 'equilibrado'],
  },
  {
    id: 'pil_0124',
    name: 'Taylor Barnard',
    first: 'Taylor',
    last: 'Barnard',
    short: 'BAR',
    nat: 'GB',
    birth: '2004-06-01',
    num: 77,
    attrs: [78, 76, 77, 75, 72, 72, 73, 75, 71, 68, 79, 70, 90, 79, 'equilibrado'],
  },
  {
    id: 'pil_0125',
    name: 'Christian Mansell',
    first: 'Christian',
    last: 'Mansell',
    short: 'MAN',
    nat: 'AU',
    birth: '2005-02-09',
    num: 23,
    attrs: [73, 75, 76, 79, 72, 72, 72, 74, 75, 64, 79, 70, 85, 87, 'equilibrado'],
  },
  {
    id: 'pil_0126',
    name: 'Luke Browning',
    first: 'Luke',
    last: 'Browning',
    short: 'BRO',
    nat: 'GB',
    birth: '2002-01-31',
    num: 14,
    attrs: [72, 71, 71, 73, 69, 68, 68, 70, 76, 62, 66, 71, 84, 84, 'equilibrado'],
  },
  {
    id: 'pil_0127',
    name: 'Martinius Stenshorne',
    first: 'Martinius',
    last: 'Stenshorne',
    short: 'STE',
    nat: 'NO',
    birth: '2006-02-02',
    num: 15,
    attrs: [69, 75, 73, 69, 74, 71, 67, 73, 72, 65, 69, 69, 79, 80, 'equilibrado'],
  },
  {
    id: 'pil_0128',
    name: 'Callum Hedge',
    first: 'Callum',
    last: 'Hedge',
    short: 'HED',
    nat: 'NZ',
    birth: '2003-11-17',
    num: 17,
    attrs: [71, 75, 74, 68, 75, 73, 70, 74, 77, 66, 71, 72, 86, 84, 'equilibrado'],
  },
  {
    id: 'pil_0129',
    name: 'Paul Aron',
    first: 'Paul',
    last: 'Aron',
    short: 'PAR',
    nat: 'EE',
    birth: '2004-02-04',
    num: 17,
    attrs: [82, 81, 84, 85, 82, 84, 79, 79, 74, 74, 82, 75, 93, 89, 'equilibrado'],
  },
  {
    id: 'pil_0130',
    name: 'Niels Koolen',
    first: 'Niels',
    last: 'Koolen',
    short: 'KOO',
    nat: 'NL',
    birth: '2001-05-25',
    num: 21,
    attrs: [67, 71, 70, 68, 73, 71, 65, 68, 73, 64, 69, 69, 75, 76, 'equilibrado'],
  },
  {
    id: 'pil_0131',
    name: 'Jonathan Browne',
    first: 'Jonathan',
    last: 'Browne',
    short: 'JBR',
    nat: 'IE',
    birth: '2000-07-10',
    num: 33,
    attrs: [65, 68, 69, 63, 71, 71, 70, 67, 65, 68, 69, 67, 75, 76, 'equilibrado'],
  },
  {
    id: 'pil_0132',
    name: 'Mari Boya',
    first: 'Mari',
    last: 'Boya',
    short: 'BOY',
    nat: 'ES',
    birth: '2004-04-13',
    num: 26,
    attrs: [71, 77, 76, 77, 72, 79, 64, 78, 76, 70, 77, 73, 80, 75, 'equilibrado'],
  },
  {
    id: 'pil_0133',
    name: 'Amaury Cordeel',
    first: 'Amaury',
    last: 'Cordeel',
    short: 'COR',
    nat: 'BE',
    birth: '2002-07-09',
    num: 7,
    attrs: [66, 64, 62, 64, 60, 57, 61, 62, 72, 60, 64, 66, 77, 70, 'equilibrado'],
  },
  {
    id: 'pil_0134',
    name: 'Brad Benavides',
    first: 'Brad',
    last: 'Benavides',
    short: 'BEN',
    nat: 'US',
    birth: '2001-07-20',
    num: 23,
    attrs: [60, 64, 64, 59, 61, 60, 60, 62, 65, 59, 67, 63, 74, 77, 'equilibrado'],
  },
  {
    id: 'pil_0135',
    name: 'Klara Kowalska',
    first: 'Klara',
    last: 'Kowalska',
    short: 'KOW',
    nat: 'PL',
    birth: '2008-04-19',
    num: 13,
    attrs: [56, 49, 50, 44, 46, 46, 53, 44, 64, 38, 45, 52, 78, 95, 'equilibrado'],
  },
  {
    id: 'pil_0136',
    name: 'Dan Ticktum',
    first: 'Dan',
    last: 'Ticktum',
    short: 'TIC',
    nat: 'GB',
    birth: '1999-06-08',
    num: 33,
    attrs: [82, 81, 74, 79, 86, 78, 77, 76, 75, 72, 75, 72, 88, 60, 'agressivo'],
  },
  {
    id: 'pil_0137',
    name: 'Roy Nissany',
    first: 'Roy',
    last: 'Nissany',
    short: 'NIS',
    nat: 'IL',
    birth: '1994-11-30',
    num: 22,
    attrs: [67, 67, 62, 66, 66, 64, 63, 64, 63, 65, 64, 65, 70, 35, 'competitivo'],
  },
  {
    id: 'pil_0138',
    name: 'Sean Gelael',
    first: 'Sean',
    last: 'Gelael',
    short: 'GEL',
    nat: 'ID',
    birth: '1996-11-27',
    num: 31,
    attrs: [83, 80, 75, 80, 81, 77, 80, 74, 78, 80, 77, 79, 86, 41, 'competitivo'],
  },
  {
    id: 'pil_0139',
    name: 'Tatiana Calderón',
    first: 'Tatiana',
    last: 'Calderón',
    short: 'CAL',
    nat: 'CO',
    birth: '1993-03-10',
    num: 11,
    attrs: [81, 85, 86, 83, 83, 88, 82, 86, 88, 87, 86, 89, 88, 39, 'analitico'],
  },
  {
    id: 'pil_0140',
    name: 'Sophia Flörsch',
    first: 'Sophia',
    last: 'Flörsch',
    short: 'FLO',
    nat: 'DE',
    birth: '2000-12-01',
    num: 99,
    attrs: [82, 83, 81, 85, 85, 83, 78, 81, 82, 80, 82, 81, 88, 67, 'equilibrado'],
  },
  {
    id: 'pil_0141',
    name: 'Clement Novalak',
    first: 'Clement',
    last: 'Novalak',
    short: 'NOV',
    nat: 'FR',
    birth: '2000-12-23',
    num: 21,
    attrs: [72, 70, 68, 72, 73, 67, 65, 65, 63, 61, 69, 64, 89, 88, 'competitivo'],
  },
  {
    id: 'pil_0142',
    name: 'Olli Caldwell',
    first: 'Olli',
    last: 'Caldwell',
    short: 'OCL',
    nat: 'GB',
    birth: '2002-06-11',
    num: 14,
    attrs: [73, 71, 68, 73, 74, 67, 69, 67, 64, 62, 69, 64, 88, 79, 'equilibrado'],
  },
  {
    id: 'pil_0143',
    name: 'Jack Aitken',
    first: 'Jack',
    last: 'Aitken',
    short: 'AIT',
    nat: 'GB',
    birth: '1995-09-23',
    num: 31,
    attrs: [83, 89, 90, 86, 87, 92, 79, 91, 89, 89, 90, 92, 91, 43, 'analitico'],
  },
  {
    id: 'pil_0144',
    name: 'Nyck de Vries',
    first: 'Nyck',
    last: 'de Vries',
    short: 'DEV',
    nat: 'NL',
    birth: '1995-02-06',
    num: 21,
    attrs: [81, 91, 92, 86, 86, 94, 84, 94, 92, 91, 95, 97, 94, 33, 'disciplinado'],
  },
  {
    id: 'pil_0145',
    name: 'Liam Sceats',
    first: 'Liam',
    last: 'Sceats',
    short: 'SCE',
    nat: 'NZ',
    birth: '2005-09-02',
    num: 23,
    attrs: [80, 81, 79, 83, 83, 80, 77, 79, 78, 74, 80, 77, 90, 80, 'competitivo'],
  },
  {
    id: 'pil_0146',
    name: 'Sebastián Montoya',
    first: 'Sebastián',
    last: 'Montoya',
    short: 'MON',
    nat: 'CO',
    birth: '2005-04-11',
    num: 11,
    attrs: [89, 92, 88, 89, 94, 92, 84, 93, 90, 88, 88, 89, 95, 56, 'agressivo'],
  },
  {
    id: 'pil_0147',
    name: 'Robert Shwartzman',
    first: 'Robert',
    last: 'Shwartzman',
    short: 'SHW',
    nat: 'IL',
    birth: '1999-09-16',
    num: 83,
    attrs: [86, 94, 93, 89, 91, 95, 88, 95, 95, 94, 96, 100, 96, 28, 'disciplinado'],
  },
  {
    id: 'pil_0148',
    name: 'Sami Meguetounif',
    first: 'Sami',
    last: 'Meguetounif',
    short: 'MEG',
    nat: 'FR',
    birth: '2004-05-24',
    num: 7,
    attrs: [69, 68, 67, 70, 71, 65, 67, 66, 63, 60, 67, 62, 91, 89, 'competitivo'],
  },
  {
    id: 'pil_0149',
    name: 'Santiago Ramos',
    first: 'Santiago',
    last: 'Ramos',
    short: 'RAM',
    nat: 'MX',
    birth: '2004-01-26',
    num: 4,
    attrs: [79, 78, 75, 79, 81, 74, 75, 75, 71, 70, 76, 72, 87, 73, 'competitivo'],
  },
  {
    id: 'pil_0151',
    name: 'Nicholas Latifi',
    first: 'Nicholas',
    last: 'Latifi',
    short: 'LAT',
    nat: 'CA',
    birth: '1995-06-29',
    num: 6,
    attrs: [77, 89, 92, 88, 86, 94, 85, 91, 90, 88, 94, 94, 94, 20, 'disciplinado'],
  },
  {
    id: 'pil_0152',
    name: 'Nikita Mazepin',
    first: 'Nikita',
    last: 'Mazepin',
    short: 'MAZ',
    nat: 'RU',
    birth: '1999-03-02',
    num: 9,
    attrs: [84, 86, 83, 85, 85, 85, 81, 86, 85, 84, 84, 87, 90, 49, 'equilibrado'],
  },
  {
    id: 'pil_0153',
    name: 'Guilherme Rama',
    first: 'Guilherme',
    last: 'Rama',
    short: 'RAM',
    nat: 'BR',
    birth: '2005-08-14',
    num: 19,
    attrs: [76, 78, 73, 78, 80, 76, 74, 74, 74, 70, 75, 73, 87, 78, 'equilibrado'],
  },
  {
    id: 'pil_0154',
    name: 'Antonio Pizzonia',
    first: 'Antonio',
    last: 'Pizzonia',
    short: 'PIZ',
    nat: 'BR',
    birth: '1980-09-11',
    num: 16,
    attrs: [82, 90, 90, 86, 87, 92, 80, 92, 90, 90, 93, 96, 92, 38, 'disciplinado'],
  },
  {
    id: 'pil_0155',
    name: 'Luciano Burti',
    first: 'Luciano',
    last: 'Burti',
    short: 'BUR',
    nat: 'BR',
    birth: '1975-03-05',
    num: 18,
    attrs: [85, 93, 95, 90, 90, 98, 87, 94, 96, 95, 94, 98, 96, 18, 'analitico'],
  },
  {
    id: 'pil_0156',
    name: 'Bernardo Pinheiro',
    first: 'Bernardo',
    last: 'Pinheiro',
    short: 'PIN',
    nat: 'PT',
    birth: '2004-07-29',
    num: 27,
    attrs: [76, 78, 74, 78, 80, 77, 76, 75, 75, 70, 76, 73, 89, 84, 'equilibrado'],
  },
  {
    id: 'pil_0157',
    name: 'Lucas Medina',
    first: 'Lucas',
    last: 'Medina',
    short: 'MED',
    nat: 'CO',
    birth: '2003-04-18',
    num: 33,
    attrs: [81, 84, 81, 84, 85, 83, 80, 83, 82, 78, 82, 80, 90, 73, 'competitivo'],
  },
  {
    id: 'pil_0158',
    name: 'Matías Zagazeta',
    first: 'Matías',
    last: 'Zagazeta',
    short: 'ZAG',
    nat: 'PE',
    birth: '2003-09-08',
    num: 8,
    attrs: [78, 76, 71, 76, 76, 73, 74, 73, 72, 70, 73, 72, 84, 66, 'equilibrado'],
  },
  {
    id: 'pil_0159',
    name: 'Pedro Piquet',
    first: 'Pedro',
    last: 'Piquet',
    short: 'PPQ',
    nat: 'BR',
    birth: '1998-07-03',
    num: 55,
    attrs: [83, 89, 88, 86, 87, 90, 84, 89, 89, 89, 88, 92, 92, 54, 'analitico'],
  },
  {
    id: 'pil_0160',
    name: 'Christian Fittipaldi',
    first: 'Christian',
    last: 'Fittipaldi',
    short: 'CFI',
    nat: 'BR',
    birth: '1971-01-18',
    num: 9,
    attrs: [85, 91, 90, 87, 88, 92, 83, 92, 91, 90, 93, 95, 92, 30, 'disciplinado'],
  },
  {
    id: 'pil_0161',
    name: 'Nicolas Costa',
    first: 'Nicolas',
    last: 'Costa',
    short: 'COS',
    nat: 'BR',
    birth: '1991-11-14',
    num: 59,
    attrs: [82, 85, 81, 85, 86, 84, 79, 83, 82, 79, 83, 81, 90, 67, 'equilibrado'],
  },
  {
    id: 'pil_0162',
    name: 'Cacá Bueno',
    first: 'Cacá',
    last: 'Bueno',
    short: 'BUE',
    nat: 'BR',
    birth: '1976-07-24',
    num: 0,
    attrs: [89, 94, 91, 90, 92, 94, 86, 94, 92, 90, 92, 94, 96, 47, 'competitivo'],
  },
  {
    id: 'pil_0163',
    name: 'Thiago Camilo',
    first: 'Thiago',
    last: 'Camilo',
    short: 'CAM',
    nat: 'BR',
    birth: '1984-09-20',
    num: 21,
    attrs: [88, 93, 92, 90, 91, 94, 85, 93, 92, 89, 92, 94, 96, 50, 'analitico'],
  },
  {
    id: 'pil_0164',
    name: 'Daniel Serra',
    first: 'Daniel',
    last: 'Serra',
    short: 'SER',
    nat: 'BR',
    birth: '1984-03-24',
    num: 29,
    attrs: [84, 91, 89, 86, 88, 92, 85, 92, 91, 90, 90, 93, 94, 47, 'equilibrado'],
  },
  {
    id: 'pil_0165',
    name: 'Ricardo Maurício',
    first: 'Ricardo',
    last: 'Maurício',
    short: 'MAU',
    nat: 'BR',
    birth: '1979-01-07',
    num: 90,
    attrs: [82, 93, 93, 86, 86, 96, 87, 96, 94, 94, 93, 97, 94, 25, 'analitico'],
  },
  {
    id: 'pil_0166',
    name: 'Gabriel Casagrande',
    first: 'Gabriel',
    last: 'Casagrande',
    short: 'CAS',
    nat: 'BR',
    birth: '1995-02-20',
    num: 83,
    attrs: [88, 92, 91, 89, 90, 93, 85, 94, 92, 91, 91, 93, 94, 33, 'competitivo'],
  },
  {
    id: 'pil_0167',
    name: 'Felipe Fraga',
    first: 'Felipe',
    last: 'Fraga',
    short: 'FRA',
    nat: 'BR',
    birth: '1995-07-03',
    num: 88,
    attrs: [83, 88, 87, 86, 85, 88, 83, 89, 88, 89, 87, 91, 90, 44, 'analitico'],
  },
  {
    id: 'pil_0168',
    name: 'Gaetano di Mauro',
    first: 'Gaetano',
    last: 'di Mauro',
    short: 'DIM',
    nat: 'BR',
    birth: '1997-07-01',
    num: 11,
    attrs: [75, 74, 70, 76, 78, 73, 70, 70, 71, 67, 72, 70, 89, 83, 'competitivo'],
  },
  {
    id: 'pil_0169',
    name: 'Átila Abreu',
    first: 'Átila',
    last: 'Abreu',
    short: 'ABR',
    nat: 'BR',
    birth: '1987-05-10',
    num: 51,
    attrs: [80, 86, 86, 83, 83, 88, 81, 88, 87, 86, 89, 92, 88, 38, 'disciplinado'],
  },
  {
    id: 'pil_0170',
    name: 'Allam Khodair',
    first: 'Allam',
    last: 'Khodair',
    short: 'KHO',
    nat: 'BR',
    birth: '1981-05-15',
    num: 18,
    attrs: [86, 89, 88, 87, 87, 89, 87, 90, 91, 92, 88, 92, 93, 49, 'analitico'],
  },
  {
    id: 'pil_0171',
    name: 'Matías Rossi',
    first: 'Matías',
    last: 'Rossi',
    short: 'ROS',
    nat: 'AR',
    birth: '1984-04-02',
    num: 117,
    attrs: [91, 93, 85, 91, 98, 89, 86, 89, 86, 80, 87, 81, 96, 74, 'agressivo'],
  },
  {
    id: 'pil_0172',
    name: 'Agustín Canapino',
    first: 'Agustín',
    last: 'Canapino',
    short: 'CAN',
    nat: 'AR',
    birth: '1990-01-19',
    num: 78,
    attrs: [91, 94, 90, 91, 93, 94, 85, 95, 91, 90, 92, 94, 96, 42, 'competitivo'],
  },
  {
    id: 'pil_0173',
    name: 'Mariano Werner',
    first: 'Mariano',
    last: 'Werner',
    short: 'WER',
    nat: 'AR',
    birth: '1988-12-30',
    num: 1,
    attrs: [87, 94, 95, 91, 90, 97, 86, 97, 95, 94, 95, 96, 96, 23, 'analitico'],
  },
  {
    id: 'pil_0174',
    name: 'Facundo Ardusso',
    first: 'Facundo',
    last: 'Ardusso',
    short: 'ARD',
    nat: 'AR',
    birth: '1988-06-24',
    num: 83,
    attrs: [83, 92, 90, 88, 89, 93, 85, 95, 92, 91, 94, 96, 94, 30, 'disciplinado'],
  },
*/
export const driversRawData = canonicalDriversRawData

export const drivers: Driver[] = driversRawData.map((d, index) => {
  const qPace = d.attrs[0]
  const rPace = d.attrs[1]
  const cons = d.attrs[2]
  const over = d.attrs[4]
  // Overall oficial ponderado a partir dos atributos-chave
  const overall = Math.round(qPace * 0.3 + rPace * 0.35 + cons * 0.2 + over * 0.15)
  // Regra central APEX GP Manager (CATALOG-REPAIR-01):
  // No catálogo canônico base (sem carreira), nenhum piloto tem equipe estática pré-atribuída.
  // Equipe atual é SEMPRE resolvida dinamicamente no contexto da carreira/temporada.
  const teamAssigned = 'Sem equipe'

  return {
    id: d.id,
    displayIndex: index + 1,
    nome: d.name,
    primeiroNome: d.first,
    sobrenome: d.last,
    sigla: d.short,
    pais: d.nat,
    codigoPais: d.nat,
    equipe: teamAssigned,
    numeroPreferido: d.num,
    dataNascimento: d.birth,
    overall,
    ritmo: rPace,
    consistencia: cons,
    ultrapassagem: over,
    imagem: getDriverPortrait(d.id),
    atributos: {
      qualifyingPace: d.attrs[0],
      racePace: d.attrs[1],
      consistency: d.attrs[2],
      starts: d.attrs[3],
      overtaking: d.attrs[4],
      defending: d.attrs[5],
      wetWeather: d.attrs[6],
      tyreManagement: d.attrs[7],
      adaptability: d.attrs[8],
      technicalFeedback: d.attrs[9],
      pressureControl: d.attrs[10],
      teamwork: d.attrs[11],
      potentialMax: d.attrs[12],
      developmentRate: d.attrs[13],
      personality: d.attrs[14],
    },
  }
})

/**
 * Localiza um piloto no catálogo canônico aceitando múltiplos formatos de ID:
 * - 'pil_0001', 'driver_0001', 'DRV_0041', '1', ou ID interno.
 */
export function findCanonicalDriver(driverId: string | null | undefined): Driver | undefined {
  if (!driverId) return undefined
  const trimmed = String(driverId).trim()
  if (!trimmed) return undefined

  // 1. Busca direta por ID
  const direct = drivers.find((d) => d.id === trimmed)
  if (direct) return direct

  // 2. Mapeamento cruzado driver_XXXX <-> pil_XXXX
  if (trimmed.startsWith('driver_')) {
    const pilId = trimmed.replace('driver_', 'pil_')
    const match = drivers.find((d) => d.id === pilId)
    if (match) return match
  } else if (trimmed.startsWith('pil_')) {
    const drvId = trimmed.replace('pil_', 'driver_')
    const match = drivers.find((d) => d.id === drvId)
    if (match) return match
  }

  // 3. Resolução por número/índice posicional canônico (1 a 188)
  const num = trimmed.replace(/\D/g, '')
  if (num) {
    const pad4 = num.padStart(4, '0')
    const match =
      drivers.find((d) => d.id === `pil_${pad4}` || d.id === `driver_${pad4}`) ||
      drivers.find((d) => d.displayIndex === parseInt(num, 10))
    if (match) return match
  }

  // 4. Busca por nome completo (caso salvo por display_name)
  const lower = trimmed.toLowerCase()
  const nameMatch = drivers.find((d) => d.nome.toLowerCase() === lower)
  if (nameMatch) return nameMatch

  // 5. ROOKIE-GEN-01B: Resolução de pilotos gerados procedurais (gen_...)
  if (trimmed.startsWith('gen_')) {
    const proceduralMatch = getRegisteredProceduralDriver(trimmed)
    if (proceduralMatch) return proceduralMatch
  }

  return undefined
}
