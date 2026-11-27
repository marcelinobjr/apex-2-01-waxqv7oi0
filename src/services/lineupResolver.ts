// src/services/lineupResolver.ts
// APEX GP Manager 2.0 — CATALOG-REPAIR-01
// Serviço central de resolução canônica de vínculos de equipes, pilotos e fotos.
// Regra central: a equipe atual do piloto é SEMPRE determinada pelo vínculo válido
// na carreira e temporada selecionadas — NUNCA pela ordem de catálogo ou atributos estáticos.

import { Driver, Team, teams, drivers, findCanonicalDriver } from '@/data/game'
import { assetsResolver } from './assetsResolver'
import { CareerRecord, CareerStateRecord } from './career'
import { DriverContractRecord } from './driverMarketService'

export interface DriverLineupStatus {
  driverId: string
  currentTeamId: string | null
  currentTeamName: string
  currentTeamCode: string | null
  currentTeamColor: string | null
  role: 'PRIMARY_1' | 'PRIMARY_2' | 'RESERVE' | 'ACADEMY' | 'FREE_AGENT'
  statusLabel: 'Contratado' | 'Sem equipe' | 'Fora do grid' | 'Aposentado'
  isContracted: boolean
  contractSummary?: {
    salaryAnnual?: number
    durationYears?: number
    endSeason?: number
    buyoutClause?: number
  }
}

export interface TeamLineupStatus {
  teamId: string
  driver1: Driver | null
  driver2: Driver | null
  reserveDriver?: Driver | null
  driver1Contract?: DriverContractRecord
  driver2Contract?: DriverContractRecord
  reserveDriverContract?: DriverContractRecord
  isParticipatingInCareer: boolean
  lineupState: 'FULL' | 'ONE_SEAT_OPEN' | 'NO_DRIVERS' | 'OFF_GRID' | 'CATALOG_BASELINE'
  lineupDescription: string
}

/**
 * Mapeamento canônico das 33 equipes para seus assets oficiais:
 * - car_photo: AST-CAR-* (equipes/equipe_*.jpg)
 * - team_emblem: AST-EMB-* (emblemas/emblema_*.jpg)
 * - team_logo_reduced: AST-LGR-* (logo_reduzida/lr_*.jpg)
 */
export interface CanonicalTeamAssetDef {
  teamId: string
  code: string
  name: string
  carFileNum: string // '0019'
  carAssetId: string // 'AST-CAR-0019'
  carFilePath: string // 'equipes/equipe_0019.jpg'
  emblemFileNum: string // '0001'
  emblemAssetId: string // 'AST-EMB-0001'
  emblemFilePath: string // 'emblemas/emblema_0001.jpg'
  smallLogoFileNum: string // '0001'
  smallLogoAssetId: string // 'AST-LGR-0001'
  smallLogoFilePath: string // 'logo_reduzida/lr_0001.jpg'
}

export const CANONICAL_TEAM_ASSETS: Record<string, CanonicalTeamAssetDef> = {
  team_0001: {
    teamId: 'team_0001',
    code: 'MER',
    name: 'Mercedes',
    carFileNum: '0019',
    carAssetId: 'AST-CAR-0019',
    carFilePath: 'equipes/equipe_0019.jpg',
    emblemFileNum: '0019',
    emblemAssetId: 'AST-EMB-0019',
    emblemFilePath: 'emblemas/emblema_0019.jpg',
    smallLogoFileNum: '0019',
    smallLogoAssetId: 'AST-LGR-0019',
    smallLogoFilePath: 'logo_reduzida/lr_0019.jpg',
  },
  team_0002: {
    teamId: 'team_0002',
    code: 'MCL',
    name: 'McLaren',
    carFileNum: '0018',
    carAssetId: 'AST-CAR-0018',
    carFilePath: 'equipes/equipe_0018.jpg',
    emblemFileNum: '0018',
    emblemAssetId: 'AST-EMB-0018',
    emblemFilePath: 'emblemas/emblema_0018.jpg',
    smallLogoFileNum: '0018',
    smallLogoAssetId: 'AST-LGR-0018',
    smallLogoFilePath: 'logo_reduzida/lr_0018.jpg',
  },
  team_0003: {
    teamId: 'team_0003',
    code: 'FER',
    name: 'Ferrari',
    carFileNum: '0011',
    carAssetId: 'AST-CAR-0011',
    carFilePath: 'equipes/equipe_0011.jpg',
    emblemFileNum: '0011',
    emblemAssetId: 'AST-EMB-0011',
    emblemFilePath: 'emblemas/emblema_0011.jpg',
    smallLogoFileNum: '0011',
    smallLogoAssetId: 'AST-LGR-0011',
    smallLogoFilePath: 'logo_reduzida/lr_0011.jpg',
  },
  team_0004: {
    teamId: 'team_0004',
    code: 'RBR',
    name: 'Red Bull Racing',
    carFileNum: '0023',
    carAssetId: 'AST-CAR-0023',
    carFilePath: 'equipes/equipe_0023.jpg',
    emblemFileNum: '0023',
    emblemAssetId: 'AST-EMB-0023',
    emblemFilePath: 'emblemas/emblema_0023.jpg',
    smallLogoFileNum: '0023',
    smallLogoAssetId: 'AST-LGR-0023',
    smallLogoFilePath: 'logo_reduzida/lr_0023.jpg',
  },
  team_0005: {
    teamId: 'team_0005',
    code: 'AMR',
    name: 'Aston Martin',
    carFileNum: '0005',
    carAssetId: 'AST-CAR-0005',
    carFilePath: 'equipes/equipe_0005.jpg',
    emblemFileNum: '0005',
    emblemAssetId: 'AST-EMB-0005',
    emblemFilePath: 'emblemas/emblema_0005.jpg',
    smallLogoFileNum: '0005',
    smallLogoAssetId: 'AST-LGR-0005',
    smallLogoFilePath: 'logo_reduzida/lr_0005.jpg',
  },
  team_0006: {
    teamId: 'team_0006',
    code: 'AUD',
    name: 'Audi',
    carFileNum: '0006',
    carAssetId: 'AST-CAR-0006',
    carFilePath: 'equipes/equipe_0006.jpg',
    emblemFileNum: '0006',
    emblemAssetId: 'AST-EMB-0006',
    emblemFilePath: 'emblemas/emblema_0006.jpg',
    smallLogoFileNum: '0006',
    smallLogoAssetId: 'AST-LGR-0006',
    smallLogoFilePath: 'logo_reduzida/lr_0006.jpg',
  },
  team_0007: {
    teamId: 'team_0007',
    code: 'WIL',
    name: 'Williams',
    carFileNum: '0028',
    carAssetId: 'AST-CAR-0028',
    carFilePath: 'equipes/equipe_0028.jpg',
    emblemFileNum: '0028',
    emblemAssetId: 'AST-EMB-0028',
    emblemFilePath: 'emblemas/emblema_0028.jpg',
    smallLogoFileNum: '0028',
    smallLogoAssetId: 'AST-LGR-0028',
    smallLogoFilePath: 'logo_reduzida/lr_0028.jpg',
  },
  team_0008: {
    teamId: 'team_0008',
    code: 'RBU',
    name: 'Racing Bulls',
    carFileNum: '0022',
    carAssetId: 'AST-CAR-0022',
    carFilePath: 'equipes/equipe_0022.jpg',
    emblemFileNum: '0022',
    emblemAssetId: 'AST-EMB-0022',
    emblemFilePath: 'emblemas/emblema_0022.jpg',
    smallLogoFileNum: '0022',
    smallLogoAssetId: 'AST-LGR-0022',
    smallLogoFilePath: 'logo_reduzida/lr_0022.jpg',
  },
  team_0009: {
    teamId: 'team_0009',
    code: 'HAA',
    name: 'Haas',
    carFileNum: '0013',
    carAssetId: 'AST-CAR-0013',
    carFilePath: 'equipes/equipe_0013.jpg',
    emblemFileNum: '0013',
    emblemAssetId: 'AST-EMB-0013',
    emblemFilePath: 'emblemas/emblema_0013.jpg',
    smallLogoFileNum: '0013',
    smallLogoAssetId: 'AST-LGR-0013',
    smallLogoFilePath: 'logo_reduzida/lr_0013.jpg',
  },
  team_0010: {
    teamId: 'team_0010',
    code: 'ALP',
    name: 'Alpine',
    carFileNum: '0003',
    carAssetId: 'AST-CAR-0003',
    carFilePath: 'equipes/equipe_0003.jpg',
    emblemFileNum: '0003',
    emblemAssetId: 'AST-EMB-0003',
    emblemFilePath: 'emblemas/emblema_0003.jpg',
    smallLogoFileNum: '0003',
    smallLogoAssetId: 'AST-LGR-0003',
    smallLogoFilePath: 'logo_reduzida/lr_0003.jpg',
  },
  team_0011: {
    teamId: 'team_0011',
    code: 'CAD',
    name: 'Cadillac',
    carFileNum: '0009',
    carAssetId: 'AST-CAR-0009',
    carFilePath: 'equipes/equipe_0009.jpg',
    emblemFileNum: '0009',
    emblemAssetId: 'AST-EMB-0009',
    emblemFilePath: 'emblemas/emblema_0009.jpg',
    smallLogoFileNum: '0009',
    smallLogoAssetId: 'AST-LGR-0009',
    smallLogoFilePath: 'logo_reduzida/lr_0009.jpg',
  },
  team_0012: {
    teamId: 'team_0012',
    code: 'POR',
    name: 'Porsche',
    carFileNum: '0021',
    carAssetId: 'AST-CAR-0021',
    carFilePath: 'equipes/equipe_0021.jpg',
    emblemFileNum: '0021',
    emblemAssetId: 'AST-EMB-0021',
    emblemFilePath: 'emblemas/emblema_0021.jpg',
    smallLogoFileNum: '0021',
    smallLogoAssetId: 'AST-LGR-0021',
    smallLogoFilePath: 'logo_reduzida/lr_0021.jpg',
  },
  team_0013: {
    teamId: 'team_0013',
    code: 'HON',
    name: 'Honda',
    carFileNum: '0014',
    carAssetId: 'AST-CAR-0014',
    carFilePath: 'equipes/equipe_0014.jpg',
    emblemFileNum: '0014',
    emblemAssetId: 'AST-EMB-0014',
    emblemFilePath: 'emblemas/emblema_0014.jpg',
    smallLogoFileNum: '0014',
    smallLogoAssetId: 'AST-LGR-0014',
    smallLogoFilePath: 'logo_reduzida/lr_0014.jpg',
  },
  team_0014: {
    teamId: 'team_0014',
    code: 'LAM',
    name: 'Lamborghini',
    carFileNum: '0016',
    carAssetId: 'AST-CAR-0016',
    carFilePath: 'equipes/equipe_0016.jpg',
    emblemFileNum: '0016',
    emblemAssetId: 'AST-EMB-0016',
    emblemFilePath: 'emblemas/emblema_0016.jpg',
    smallLogoFileNum: '0016',
    smallLogoAssetId: 'AST-LGR-0016',
    smallLogoFilePath: 'logo_reduzida/lr_0016.jpg',
  },
  team_0015: {
    teamId: 'team_0015',
    code: 'AND',
    name: 'Andretti',
    carFileNum: '0004',
    carAssetId: 'AST-CAR-0004',
    carFilePath: 'equipes/equipe_0004.jpg',
    emblemFileNum: '0004',
    emblemAssetId: 'AST-EMB-0004',
    emblemFilePath: 'emblemas/emblema_0004.jpg',
    smallLogoFileNum: '0004',
    smallLogoAssetId: 'AST-LGR-0004',
    smallLogoFilePath: 'logo_reduzida/lr_0004.jpg',
  },
  team_0016: {
    teamId: 'team_0016',
    code: 'BYD',
    name: 'BYD',
    carFileNum: '0008',
    carAssetId: 'AST-CAR-0008',
    carFilePath: 'equipes/equipe_0008.jpg',
    emblemFileNum: '0008',
    emblemAssetId: 'AST-EMB-0008',
    emblemFilePath: 'emblemas/emblema_0008.jpg',
    smallLogoFileNum: '0008',
    smallLogoAssetId: 'AST-LGR-0008',
    smallLogoFilePath: 'logo_reduzida/lr_0008.jpg',
  },
  team_0017: {
    teamId: 'team_0017',
    code: 'PEN',
    name: 'Penske',
    carFileNum: '0020',
    carAssetId: 'AST-CAR-0020',
    carFilePath: 'equipes/equipe_0020.jpg',
    emblemFileNum: '0020',
    emblemAssetId: 'AST-EMB-0020',
    emblemFilePath: 'emblemas/emblema_0020.jpg',
    smallLogoFileNum: '0020',
    smallLogoAssetId: 'AST-LGR-0020',
    smallLogoFilePath: 'logo_reduzida/lr_0020.jpg',
  },
  team_0018: {
    teamId: 'team_0018',
    code: 'LOT',
    name: 'Lotus',
    carFileNum: '0017',
    carAssetId: 'AST-CAR-0017',
    carFilePath: 'equipes/equipe_0017.jpg',
    emblemFileNum: '0017',
    emblemAssetId: 'AST-EMB-0017',
    emblemFilePath: 'emblemas/emblema_0018.jpg',
    smallLogoFileNum: '0017',
    smallLogoAssetId: 'AST-LGR-0017',
    smallLogoFilePath: 'logo_reduzida/lr_0017.jpg',
  },
  team_0019: {
    teamId: 'team_0019',
    code: 'TOY',
    name: 'Toyota',
    carFileNum: '0027',
    carAssetId: 'AST-CAR-0027',
    carFilePath: 'equipes/equipe_0027.jpg',
    emblemFileNum: '0027',
    emblemAssetId: 'AST-EMB-0027',
    emblemFilePath: 'emblemas/emblema_0027.jpg',
    smallLogoFileNum: '0027',
    smallLogoAssetId: 'AST-LGR-0027',
    smallLogoFilePath: 'logo_reduzida/lr_0027.jpg',
  },
  team_0020: {
    teamId: 'team_0020',
    code: 'BEN',
    name: 'Benetton',
    carFileNum: '0007',
    carAssetId: 'AST-CAR-0007',
    carFilePath: 'equipes/equipe_0007.jpg',
    emblemFileNum: '0007',
    emblemAssetId: 'AST-EMB-0007',
    emblemFilePath: 'emblemas/emblema_0007.jpg',
    smallLogoFileNum: '0007',
    smallLogoAssetId: 'AST-LGR-0007',
    smallLogoFilePath: 'logo_reduzida/lr_0007.jpg',
  },
  team_0021: {
    teamId: 'team_0021',
    code: 'COP',
    name: 'Copersucar',
    carFileNum: '0010',
    carAssetId: 'AST-CAR-0010',
    carFilePath: 'equipes/equipe_0010.jpg',
    emblemFileNum: '0010',
    emblemAssetId: 'AST-EMB-0010',
    emblemFilePath: 'emblemas/emblema_0010.jpg',
    smallLogoFileNum: '0010',
    smallLogoAssetId: 'AST-LGR-0010',
    smallLogoFilePath: 'logo_reduzida/lr_0010.jpg',
  },
  team_0022: {
    teamId: 'team_0022',
    code: 'ALF',
    name: 'Alfa Romeo',
    carFileNum: '0001',
    carAssetId: 'AST-CAR-0001',
    carFilePath: 'equipes/equipe_0001.jpg',
    emblemFileNum: '0001',
    emblemAssetId: 'AST-EMB-0001',
    emblemFilePath: 'emblemas/emblema_0001.jpg',
    smallLogoFileNum: '0001',
    smallLogoAssetId: 'AST-LGR-0001',
    smallLogoFilePath: 'logo_reduzida/lr_0001.jpg',
  },
  team_0023: {
    teamId: 'team_0023',
    code: 'ATU',
    name: 'AlphaTauri',
    carFileNum: '0002',
    carAssetId: 'AST-CAR-0002',
    carFilePath: 'equipes/equipe_0002.jpg',
    emblemFileNum: '0002',
    emblemAssetId: 'AST-EMB-0002',
    emblemFilePath: 'emblemas/emblema_0002.jpg',
    smallLogoFileNum: '0002',
    smallLogoAssetId: 'AST-LGR-0002',
    smallLogoFilePath: 'logo_reduzida/lr_0002.jpg',
  },
  team_0024: {
    teamId: 'team_0024',
    code: 'FIT',
    name: 'Fittipaldi',
    carFileNum: '0012',
    carAssetId: 'AST-CAR-0012',
    carFilePath: 'equipes/equipe_0012.jpg',
    emblemFileNum: '0012',
    emblemAssetId: 'AST-EMB-0012',
    emblemFilePath: 'emblemas/emblema_0012.jpg',
    smallLogoFileNum: '0012',
    smallLogoAssetId: 'AST-LGR-0012',
    smallLogoFilePath: 'logo_reduzida/lr_0012.jpg',
  },
  team_0025: {
    teamId: 'team_0025',
    code: 'JOR',
    name: 'Jordan',
    carFileNum: '0015',
    carAssetId: 'AST-CAR-0015',
    carFilePath: 'equipes/equipe_0015.jpg',
    emblemFileNum: '0015',
    emblemAssetId: 'AST-EMB-0015',
    emblemFilePath: 'emblemas/emblema_0015.jpg',
    smallLogoFileNum: '0015',
    smallLogoAssetId: 'AST-LGR-0015',
    smallLogoFilePath: 'logo_reduzida/lr_0015.jpg',
  },
  team_0026: {
    teamId: 'team_0026',
    code: 'REN',
    name: 'Renault',
    carFileNum: '0024',
    carAssetId: 'AST-CAR-0024',
    carFilePath: 'equipes/equipe_0024.jpg',
    emblemFileNum: '0024',
    emblemAssetId: 'AST-EMB-0024',
    emblemFilePath: 'emblemas/emblema_0024.jpg',
    smallLogoFileNum: '0024',
    smallLogoAssetId: 'AST-LGR-0024',
    smallLogoFilePath: 'logo_reduzida/lr_0024.jpg',
  },
  team_0027: {
    teamId: 'team_0027',
    code: 'SAU',
    name: 'Sauber',
    carFileNum: '0025',
    carAssetId: 'AST-CAR-0025',
    carFilePath: 'equipes/equipe_0025.jpg',
    emblemFileNum: '0025',
    emblemAssetId: 'AST-EMB-0025',
    emblemFilePath: 'emblemas/emblema_0025.jpg',
    smallLogoFileNum: '0025',
    smallLogoAssetId: 'AST-LGR-0025',
    smallLogoFilePath: 'logo_reduzida/lr_0025.jpg',
  },
  team_0028: {
    teamId: 'team_0028',
    code: 'TOL',
    name: 'Toleman',
    carFileNum: '0026',
    carAssetId: 'AST-CAR-0026',
    carFilePath: 'equipes/equipe_0026.jpg',
    emblemFileNum: '0026',
    emblemAssetId: 'AST-EMB-0026',
    emblemFilePath: 'emblemas/emblema_0026.jpg',
    smallLogoFileNum: '0026',
    smallLogoAssetId: 'AST-LGR-0026',
    smallLogoFilePath: 'logo_reduzida/lr_0026.jpg',
  },
  team_0029: {
    teamId: 'team_0029',
    code: 'GUR',
    name: 'Gurgel Racing',
    carFileNum: '0029',
    carAssetId: 'AST-CAR-0029',
    carFilePath: 'equipes/equipe_0029.jpg',
    emblemFileNum: '0029',
    emblemAssetId: 'AST-EMB-0029',
    emblemFilePath: 'emblemas/emblema_0029.jpg',
    smallLogoFileNum: '0029',
    smallLogoAssetId: 'AST-LGR-0029',
    smallLogoFilePath: 'logo_reduzida/lr_0029.jpg',
  },
  team_0030: {
    teamId: 'team_0030',
    code: 'HOT',
    name: 'Hotwells GP',
    carFileNum: '0030',
    carAssetId: 'AST-CAR-0030',
    carFilePath: 'equipes/equipe_0030.jpg',
    emblemFileNum: '0030',
    emblemAssetId: 'AST-EMB-0030',
    emblemFilePath: 'emblemas/emblema_0030.jpg',
    smallLogoFileNum: '0030',
    smallLogoAssetId: 'AST-LGR-0030',
    smallLogoFilePath: 'logo_reduzida/lr_0030.jpg',
  },
  team_0031: {
    teamId: 'team_0031',
    code: 'DTC',
    name: 'De Tomaso Corse',
    carFileNum: '0031',
    carAssetId: 'AST-CAR-0031',
    carFilePath: 'equipes/equipe_0031.jpg',
    emblemFileNum: '0031',
    emblemAssetId: 'AST-EMB-0031',
    emblemFilePath: 'emblemas/emblema_0031.jpg',
    smallLogoFileNum: '0031',
    smallLogoAssetId: 'AST-LGR-0031',
    smallLogoFilePath: 'logo_reduzida/lr_0031.jpg',
  },
  team_0032: {
    teamId: 'team_0032',
    code: 'LTC',
    name: 'Lotec Racing',
    carFileNum: '0032',
    carAssetId: 'AST-CAR-0032',
    carFilePath: 'equipes/equipe_0032.jpg',
    emblemFileNum: '0032',
    emblemAssetId: 'AST-EMB-0032',
    emblemFilePath: 'emblemas/emblema_0032.jpg',
    smallLogoFileNum: '0032',
    smallLogoAssetId: 'AST-LGR-0032',
    smallLogoFilePath: 'logo_reduzida/lr_0032.jpg',
  },
  team_0033: {
    teamId: 'team_0033',
    code: 'VEN',
    name: 'Venturi Motorsport',
    carFileNum: '0033',
    carAssetId: 'AST-CAR-0033',
    carFilePath: 'equipes/equipe_0033.jpg',
    emblemFileNum: '0033',
    emblemAssetId: 'AST-EMB-0033',
    emblemFilePath: 'emblemas/emblema_0033.jpg',
    smallLogoFileNum: '0033',
    smallLogoAssetId: 'AST-LGR-0033',
    smallLogoFilePath: 'logo_reduzida/lr_0033.jpg',
  },
}

/**
 * Retorna os identificadores canônicos de asset para uma equipe (carro, emblema, logo reduzida)
 */
export function getTeamAssetDef(teamId: string): CanonicalTeamAssetDef | undefined {
  return CANONICAL_TEAM_ASSETS[teamId]
}

/**
 * Resolve a escalação atual de uma equipe no contexto de uma carreira/temporada.
 * Se nenhuma carreira for informada, retorna status de catálogo (sem inventar pilotos).
 */
export function resolveTeamLineup(
  teamId: string,
  career?: CareerRecord | null,
  contracts?: DriverContractRecord[] | null,
  careerState?: CareerStateRecord | null,
): TeamLineupStatus {
  const team = teams.find((t) => t.id === teamId)
  if (!team) {
    return {
      teamId,
      driver1: null,
      driver2: null,
      reserveDriver: null,
      isParticipatingInCareer: false,
      lineupState: 'OFF_GRID',
      lineupDescription: 'Equipe não encontrada',
    }
  }

  // 1. Sem carreira selecionada: modo catálogo independente
  if (!career) {
    return {
      teamId,
      driver1: null,
      driver2: null,
      reserveDriver: null,
      isParticipatingInCareer: false,
      lineupState: 'CATALOG_BASELINE',
      lineupDescription: 'Exibição de catálogo — Escalação vinculada ao iniciar uma carreira',
    }
  }

  // 2. Com carreira: verificar se a equipe participa do grid congelado
  const frozenConfigs = career.teams_config_frozen || []
  const teamConfig = frozenConfigs.find((c) => c.teamId === teamId)

  if (!teamConfig && teamId !== career.managed_team_id) {
    return {
      teamId,
      driver1: null,
      driver2: null,
      reserveDriver: null,
      isParticipatingInCareer: false,
      lineupState: 'OFF_GRID',
      lineupDescription: 'Fora do grid desta carreira',
    }
  }

  let d1Id: string | undefined = undefined
  let d2Id: string | undefined = undefined
  let dResId: string | undefined = undefined
  let d1Contract: DriverContractRecord | undefined = undefined
  let d2Contract: DriverContractRecord | undefined = undefined
  let dResContract: DriverContractRecord | undefined = undefined

  // 3. Se houver contratos ativos passados por parâmetro, usar vínculos reais
  if (contracts && contracts.length > 0) {
    const currentYear = career.current_year || career.initial_year || 2026
    const activeTeamContracts = contracts.filter(
      (c) =>
        c.team_id === teamId &&
        c.contract_status === 'ACTIVE' &&
        c.start_season <= currentYear &&
        c.end_season >= currentYear,
    )

    const c1 = activeTeamContracts.find((c) => c.role === 'PRIMARY_1')
    const c2 = activeTeamContracts.find((c) => c.role === 'PRIMARY_2')
    const cRes = activeTeamContracts.find((c) => c.role === 'RESERVE')

    if (c1) {
      d1Id = c1.driver_id
      d1Contract = c1
    }
    if (c2) {
      d2Id = c2.driver_id
      d2Contract = c2
    }
    if (cRes) {
      dResId = cRes.driver_id
      dResContract = cRes
    }
  }

  // Se for a equipe do jogador e tiver careerState com contracts_ledger
  if (teamId === career.managed_team_id && careerState?.contracts_ledger) {
    if (!d1Id && careerState.contracts_ledger.driver1?.driverId) {
      d1Id = careerState.contracts_ledger.driver1.driverId
    }
    if (!d2Id && careerState.contracts_ledger.driver2?.driverId) {
      d2Id = careerState.contracts_ledger.driver2.driverId
    }
    if (!dResId && careerState.contracts_ledger.reserveDriver?.driverId) {
      dResId = careerState.contracts_ledger.reserveDriver.driverId
    }
  }

  // 4. Fallback para configuração congelada da carreira (lineup de abertura)
  if (!d1Id && teamConfig?.driver1Id) d1Id = teamConfig.driver1Id
  if (!d2Id && teamConfig?.driver2Id) d2Id = teamConfig.driver2Id

  const driver1 = d1Id ? findCanonicalDriver(d1Id) || null : null
  const driver2 = d2Id ? findCanonicalDriver(d2Id) || null : null
  const reserveDriver = dResId ? findCanonicalDriver(dResId) || null : null

  let lineupState: 'FULL' | 'ONE_SEAT_OPEN' | 'NO_DRIVERS' = 'FULL'
  let lineupDescription = 'Escalação completa'

  if (!driver1 && !driver2) {
    lineupState = 'NO_DRIVERS'
    lineupDescription = 'Sem pilotos contratados'
  } else if (!driver1 || !driver2) {
    lineupState = 'ONE_SEAT_OPEN'
    lineupDescription = !driver1 ? 'Vaga em aberto no cockpit 1' : 'Vaga em aberto no cockpit 2'
  }

  return {
    teamId,
    driver1,
    driver2,
    reserveDriver,
    driver1Contract: d1Contract,
    driver2Contract: d2Contract,
    reserveDriverContract: dResContract,
    isParticipatingInCareer: true,
    lineupState,
    lineupDescription,
  }
}

/**
 * Resolve a equipe atual de um piloto.
 * REGRA FUNDAMENTAL:
 * - Se não houver carreira: retorna "Sem equipe" (nunca associação estática ou por índice).
 * - Se houver carreira: verifica contratos vigentes ou lineup congelado.
 * - Piloto sem contrato ativo: retorna "Sem equipe" (livre no mercado).
 */
export function resolveDriverTeamStatus(
  driverId: string,
  career?: CareerRecord | null,
  contracts?: DriverContractRecord[] | null,
  careerState?: CareerStateRecord | null,
): DriverLineupStatus {
  // 1. Sem carreira: catálogo público é livre de associações falsas
  if (!career) {
    return {
      driverId,
      currentTeamId: null,
      currentTeamName: 'Sem equipe',
      currentTeamCode: null,
      currentTeamColor: null,
      role: 'FREE_AGENT',
      statusLabel: 'Sem equipe',
      isContracted: false,
    }
  }

  const currentYear = career.current_year || career.initial_year || 2026

  // 2. Se houver lista de contratos ativa
  if (contracts && contracts.length > 0) {
    const activeContract = contracts.find(
      (c) =>
        c.driver_id === driverId &&
        c.contract_status === 'ACTIVE' &&
        c.start_season <= currentYear &&
        c.end_season >= currentYear,
    )

    if (activeContract) {
      const team = teams.find((t) => t.id === activeContract.team_id)
      return {
        driverId,
        currentTeamId: activeContract.team_id,
        currentTeamName: team?.nome || activeContract.team_id,
        currentTeamCode: team?.codigo || null,
        currentTeamColor: team?.corPrimaria || null,
        role: activeContract.role,
        statusLabel: 'Contratado',
        isContracted: true,
        contractSummary: {
          salaryAnnual: activeContract.salary_annual,
          endSeason: activeContract.end_season,
          durationYears: activeContract.end_season - activeContract.start_season + 1,
          buyoutClause: activeContract.buyout_clause,
        },
      }
    }

    // Também verifica equivalência cruzada driver_XXXX / pil_XXXX no contrato ativo
    const altDriverId = driverId.startsWith('driver_')
      ? driverId.replace('driver_', 'pil_')
      : driverId.startsWith('pil_')
        ? driverId.replace('pil_', 'driver_')
        : driverId
    const activeContractAlt = contracts.find(
      (c) =>
        c.driver_id === altDriverId &&
        c.contract_status === 'ACTIVE' &&
        c.start_season <= currentYear &&
        c.end_season >= currentYear,
    )
    if (activeContractAlt) {
      const team = teams.find((t) => t.id === activeContractAlt.team_id)
      return {
        driverId,
        currentTeamId: activeContractAlt.team_id,
        currentTeamName: team?.nome || activeContractAlt.team_id,
        currentTeamCode: team?.codigo || null,
        currentTeamColor: team?.corPrimaria || null,
        role: activeContractAlt.role,
        statusLabel: 'Contratado',
        isContracted: true,
        contractSummary: {
          salaryAnnual: activeContractAlt.salary_annual,
          endSeason: activeContractAlt.end_season,
          durationYears: activeContractAlt.end_season - activeContractAlt.start_season + 1,
          buyoutClause: activeContractAlt.buyout_clause,
        },
      }
    }
  }

  // 3. Verificar contracts_ledger do jogador (se equipe gerenciada)
  if (careerState?.contracts_ledger) {
    const l = careerState.contracts_ledger
    const d1Match =
      l.driver1?.driverId === driverId ||
      (l.driver1?.driverId &&
        l.driver1.driverId.replace('driver_', 'pil_') === driverId.replace('driver_', 'pil_'))
    const d2Match =
      l.driver2?.driverId === driverId ||
      (l.driver2?.driverId &&
        l.driver2.driverId.replace('driver_', 'pil_') === driverId.replace('driver_', 'pil_'))

    if (d1Match && l.driver1) {
      const managed = teams.find((t) => t.id === career.managed_team_id)
      return {
        driverId,
        currentTeamId: career.managed_team_id,
        currentTeamName: managed?.nome || 'Equipe Principal',
        currentTeamCode: managed?.codigo || null,
        currentTeamColor: managed?.corPrimaria || null,
        role: 'PRIMARY_1',
        statusLabel: 'Contratado',
        isContracted: true,
        contractSummary: {
          salaryAnnual: l.driver1.salaryAnnual,
          durationYears: l.driver1.durationYears,
        },
      }
    }
    if (d2Match && l.driver2) {
      const managed = teams.find((t) => t.id === career.managed_team_id)
      return {
        driverId,
        currentTeamId: career.managed_team_id,
        currentTeamName: managed?.nome || 'Equipe Principal',
        currentTeamCode: managed?.codigo || null,
        currentTeamColor: managed?.corPrimaria || null,
        role: 'PRIMARY_2',
        statusLabel: 'Contratado',
        isContracted: true,
        contractSummary: {
          salaryAnnual: l.driver2.salaryAnnual,
          durationYears: l.driver2.durationYears,
        },
      }
    }

    const dResMatch =
      l.reserveDriver?.driverId === driverId ||
      (l.reserveDriver?.driverId &&
        l.reserveDriver.driverId.replace('driver_', 'pil_') === driverId.replace('driver_', 'pil_'))

    if (dResMatch && l.reserveDriver) {
      const managed = teams.find((t) => t.id === career.managed_team_id)
      return {
        driverId,
        currentTeamId: career.managed_team_id,
        currentTeamName: managed?.nome || 'Equipe Principal',
        currentTeamCode: managed?.codigo || null,
        currentTeamColor: managed?.corPrimaria || null,
        role: 'RESERVE',
        statusLabel: 'Contratado',
        isContracted: true,
        contractSummary: {
          salaryAnnual: l.reserveDriver.salaryAnnual,
          durationYears: l.reserveDriver.durationYears,
        },
      }
    }
  }

  // 4. Verificar grid congelado de abertura
  const frozenConfigs = career.teams_config_frozen || []
  for (const tc of frozenConfigs) {
    const d1Match =
      tc.driver1Id === driverId ||
      (tc.driver1Id &&
        tc.driver1Id.replace('driver_', 'pil_') === driverId.replace('driver_', 'pil_'))
    const d2Match =
      tc.driver2Id === driverId ||
      (tc.driver2Id &&
        tc.driver2Id.replace('driver_', 'pil_') === driverId.replace('driver_', 'pil_'))
    const dResId = (tc as any).reserveDriverId
    const dResMatch =
      dResId === driverId ||
      (dResId && dResId.replace('driver_', 'pil_') === driverId.replace('driver_', 'pil_'))

    if (d1Match) {
      const team = teams.find((t) => t.id === tc.teamId)
      return {
        driverId,
        currentTeamId: tc.teamId,
        currentTeamName: team?.nome || tc.teamName || tc.teamId,
        currentTeamCode: team?.codigo || tc.teamCode || null,
        currentTeamColor: team?.corPrimaria || null,
        role: 'PRIMARY_1',
        statusLabel: 'Contratado',
        isContracted: true,
      }
    }
    if (d2Match) {
      const team = teams.find((t) => t.id === tc.teamId)
      return {
        driverId,
        currentTeamId: tc.teamId,
        currentTeamName: team?.nome || tc.teamName || tc.teamId,
        currentTeamCode: team?.codigo || tc.teamCode || null,
        currentTeamColor: team?.corPrimaria || null,
        role: 'PRIMARY_2',
        statusLabel: 'Contratado',
        isContracted: true,
      }
    }
    if (dResMatch) {
      const team = teams.find((t) => t.id === tc.teamId)
      return {
        driverId,
        currentTeamId: tc.teamId,
        currentTeamName: team?.nome || tc.teamName || tc.teamId,
        currentTeamCode: team?.codigo || tc.teamCode || null,
        currentTeamColor: team?.corPrimaria || null,
        role: 'RESERVE',
        statusLabel: 'Contratado',
        isContracted: true,
      }
    }
  }

  // 5. Verificar se piloto está aposentado (RETIRED) no lifecycle
  const lifecycle =
    careerState?.contracts_ledger?.driverLifecycles?.[driverId] ||
    careerState?.contracts_ledger?.driverLifecycles?.[
      driverId.startsWith('driver_')
        ? driverId.replace('driver_', 'pil_')
        : driverId.replace('pil_', 'driver_')
    ]
  if (lifecycle?.status === 'RETIRED') {
    return {
      driverId,
      currentTeamId: null,
      currentTeamName: 'Aposentado',
      currentTeamCode: null,
      currentTeamColor: null,
      role: 'FREE_AGENT',
      statusLabel: 'Aposentado',
      isContracted: false,
    }
  }

  // 6. Piloto não vinculado a nenhuma equipe participante da carreira
  return {
    driverId,
    currentTeamId: null,
    currentTeamName: 'Sem equipe',
    currentTeamCode: null,
    currentTeamColor: null,
    role: 'FREE_AGENT',
    statusLabel: 'Sem equipe',
    isContracted: false,
  }
}
