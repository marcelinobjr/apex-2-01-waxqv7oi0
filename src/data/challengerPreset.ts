/**
 * challengerPreset — APEX Challenger 2026 (ENTREGA-04)
 *
 * A Challenger é um campeonato INDEPENDENTE dentro do mesmo universo da F1.
 * Ela não é F2, não é F3 e não é F1 Academy: essas três são as categorias de
 * base (feederState / academyState) e continuam exatamente como estão. A
 * Challenger tem grid próprio, calendário próprio e dois mundiais próprios.
 *
 * REGRAS QUE ESTE ARQUIVO RESPEITA
 * --------------------------------
 *   - Escalação aprovada pelo proprietário, 22 equipes x 3 pilotos = 66 pilotos.
 *   - Todo piloto e toda equipe é ID PERMANENTE do catálogo (`team_XXXX`,
 *     `pil_XXXX`, `ENG-XXXX`). Nenhum nome inventado, nenhum índice posicional.
 *   - O nome é só leitura humana; o motor usa o ID.
 *   - Somados aos 33 pilotos da F1, o universo completo fecha em 99 contratos —
 *     exatamente o número aprovado, sem sobra e sem sobreposição.
 *
 * CONFERIDO CONTRA O CATÁLOGO (APEX2_catalogos_v01):
 *   33 equipes, 188 pilotos, 11 motores. As 22 equipes abaixo são team_0012 a
 *   team_0033; os 66 pilotos são todos `active: true`; a interseção com os 33
 *   pilotos da F1 é VAZIA.
 */

import { teams, engines } from '@/data/game'

/** Uma vaga da Challenger: dois titulares, um reserva e o motor. */
export interface ChallengerLineup {
  teamId: string
  /** Nome para leitura humana — NÃO é identificador. */
  teamName: string
  driver1Id: string
  driver2Id: string
  reserveDriverId: string
  engineId: string
}

/**
 * Escalação aprovada da APEX Challenger 2026 — 22 equipes, 44 titulares,
 * 22 reservas. Exatamente a tabela do proprietário, na ordem dada.
 */
export const CHALLENGER_2026_LINEUP: readonly ChallengerLineup[] = [
  {
    teamId: 'team_0012',
    teamName: 'Porsche',
    driver1Id: 'pil_0079', // Pascal Wehrlein
    driver2Id: 'pil_0024', // Kévin Estre
    reserveDriverId: 'pil_0163', // Matt Campbell
    engineId: 'ENG-0008', // Porsche
  },
  {
    teamId: 'team_0013',
    teamName: 'Honda',
    driver1Id: 'pil_0019', // Scott Dixon
    driver2Id: 'pil_0161', // Marcus Armstrong
    reserveDriverId: 'pil_0181', // Takuma Sato
    engineId: 'ENG-0004', // Honda
  },
  {
    teamId: 'team_0014',
    teamName: 'Lamborghini',
    driver1Id: 'pil_0166', // Mirko Bortolotti
    driver2Id: 'pil_0164', // Matteo Cairoli
    reserveDriverId: 'pil_0054', // Gabriel Minì
    engineId: 'ENG-0010', // Lamborghini
  },
  {
    teamId: 'team_0015',
    teamName: 'Andretti',
    driver1Id: 'pil_0037', // Colton Herta
    driver2Id: 'pil_0041', // Kyle Kirkwood
    reserveDriverId: 'pil_0158', // Logan Sargeant
    engineId: 'ENG-0006', // Renault
  },
  {
    teamId: 'team_0016',
    teamName: 'BYD',
    driver1Id: 'pil_0109', // Oliver Rowland
    driver2Id: 'pil_0170', // Nyck de Vries
    reserveDriverId: 'pil_0136', // Dan Ticktum
    engineId: 'ENG-0007', // Toyota
  },
  {
    teamId: 'team_0017',
    teamName: 'Penske',
    driver1Id: 'pil_0056', // Josef Newgarden
    driver2Id: 'pil_0053', // Scott McLaughlin
    reserveDriverId: 'pil_0063', // Will Power
    engineId: 'ENG-0008', // Porsche
  },
  {
    teamId: 'team_0018',
    teamName: 'Lotus',
    driver1Id: 'pil_0152', // Jack Aitken
    driver2Id: 'pil_0140', // Callum Ilott
    reserveDriverId: 'pil_0091', // Sam Bird
    engineId: 'ENG-0006', // Renault
  },
  {
    teamId: 'team_0019',
    teamName: 'Toyota',
    driver1Id: 'pil_0042', // Kamui Kobayashi
    driver2Id: 'pil_0096', // Ryo Hirakawa
    reserveDriverId: 'pil_0119', // Ritomo Miyata
    engineId: 'ENG-0007', // Toyota
  },
  {
    teamId: 'team_0020',
    teamName: 'Benetton',
    driver1Id: 'pil_0101', // António Félix da Costa
    driver2Id: 'pil_0138', // Daniil Kvyat
    reserveDriverId: 'pil_0104', // Dino Beganovic
    engineId: 'ENG-0006', // Renault
  },
  {
    teamId: 'team_0021',
    teamName: 'Copersucar',
    driver1Id: 'pil_0022', // Felipe Drugovich
    driver2Id: 'pil_0107', // Caio Collet
    reserveDriverId: 'pil_0027', // Rafaela Ferreira
    engineId: 'ENG-0003', // Ford
  },
  {
    teamId: 'team_0022',
    teamName: 'Alfa Romeo',
    driver1Id: 'pil_0044', // Robert Kubica
    driver2Id: 'pil_0029', // Antonio Fuoco
    reserveDriverId: 'pil_0177', // Robert Shwartzman
    engineId: 'ENG-0002', // Ferrari
  },
  {
    teamId: 'team_0023',
    teamName: 'AlphaTauri',
    driver1Id: 'pil_0145', // Dennis Hauger
    driver2Id: 'pil_0073', // Nikola Tsolov
    reserveDriverId: 'pil_0116', // Josep María "Pepe" Martí
    engineId: 'ENG-0004', // Honda
  },
  {
    teamId: 'team_0024',
    teamName: 'Fittipaldi',
    driver1Id: 'pil_0028', // Pietro Fittipaldi
    driver2Id: 'pil_0149', // Enzo Fittipaldi
    reserveDriverId: 'pil_0148', // Emerson Fittipaldi Jr
    engineId: 'ENG-0003', // Ford
  },
  {
    teamId: 'team_0025',
    teamName: 'Jordan',
    driver1Id: 'pil_0097', // Kevin Magnussen
    driver2Id: 'pil_0103', // Alex Dunne
    reserveDriverId: 'pil_0131', // Jonathan Browne
    engineId: 'ENG-0004', // Honda
  },
  {
    teamId: 'team_0026',
    teamName: 'Renault',
    driver1Id: 'pil_0077', // Jean-Éric Vergne
    driver2Id: 'pil_0110', // Théo Pourchaire
    reserveDriverId: 'pil_0088', // Victor Martins
    engineId: 'ENG-0006', // Renault
  },
  {
    teamId: 'team_0027',
    teamName: 'Sauber',
    driver1Id: 'pil_0082', // Sébastien Buemi
    driver2Id: 'pil_0159', // Louis Delétraz
    reserveDriverId: 'pil_0094', // Edoardo Mortara
    engineId: 'ENG-0002', // Ferrari
  },
  {
    teamId: 'team_0028',
    teamName: 'Toleman',
    driver1Id: 'pil_0139', // Alex Lynn
    driver2Id: 'pil_0120', // Louis Foster
    reserveDriverId: 'pil_0188', // Zak O'Sullivan
    engineId: 'ENG-0009', // BMW
  },
  {
    teamId: 'team_0029',
    teamName: 'Gurgel',
    driver1Id: 'pil_0055', // Felipe Nasr
    driver2Id: 'pil_0087', // Pipo Derani
    reserveDriverId: 'pil_0151', // Hélio Castroneves
    engineId: 'ENG-0011', // Peugeot
  },
  {
    teamId: 'team_0030',
    teamName: 'Hotwells',
    driver1Id: 'pil_0171', // Pato O'Ward
    driver2Id: 'pil_0090', // Alexander Rossi
    reserveDriverId: 'pil_0106', // Santino Ferrucci
    engineId: 'ENG-0009', // BMW
  },
  {
    teamId: 'team_0031',
    teamName: 'De Tomaso',
    driver1Id: 'pil_0033', // Alessandro Pier Guidi
    driver2Id: 'pil_0172', // Raffaele Marciello
    reserveDriverId: 'pil_0118', // Sebastián Montoya
    engineId: 'ENG-0010', // Lamborghini
  },
  {
    teamId: 'team_0032',
    teamName: 'Lotec',
    driver1Id: 'pil_0173', // René Rast
    driver2Id: 'pil_0160', // Marco Wittmann
    reserveDriverId: 'pil_0093', // Maximilian Günther
    engineId: 'ENG-0005', // Mercedes
  },
  {
    teamId: 'team_0033',
    teamName: 'Venturi',
    driver1Id: 'pil_0014', // Nick Cassidy
    driver2Id: 'pil_0075', // Stoffel Vandoorne
    reserveDriverId: 'pil_0025', // Mitch Evans
    engineId: 'ENG-0011', // Peugeot
  },
] as const

/** IDs das equipes da Challenger, derivados da tabela. */
export const CHALLENGER_2026_TEAM_IDS: readonly string[] = CHALLENGER_2026_LINEUP.map(
  (l) => l.teamId,
)

/**
 * GRID F1 2026 — escalação aprovada (11 equipes).
 *
 * Mesma tabela da Carreira Rápida, num formato único para que o wizard da
 * Personalizada monte o default do universo inteiro (F1 + Challenger) com um
 * só import.
 *
 * DUAS CORREÇÕES EM RELAÇÃO À TABELA ENVIADA (medidas no catálogo):
 *
 *   1. Jordan / reserva — a tabela diz "Max Browne". O catálogo NÃO tem Max
 *      Browne; tem `pil_0131` **Jonathan Browne** (irlandês), que já é o
 *      reserva da escalação aprovada da Carreira Rápida. Usei o do catálogo.
 *
 *   2. De Tomaso / reserva — a tabela diz "Juan Pablo Montoya". O catálogo não
 *      tem Juan Pablo; tem `pil_0118` **Sebastián Montoya** (colombiano, filho
 *      de Juan Pablo). Usei o ID existente.
 */
export const CHALLENGER_GRID_F1: readonly ChallengerLineup[] = [
  {
    teamId: 'team_0001',
    teamName: 'Mercedes',
    driver1Id: 'pil_0069', // George Russell
    driver2Id: 'pil_0003', // Kimi Antonelli
    reserveDriverId: 'pil_0100', // Frederik Vesti
    engineId: 'ENG-0005', // Mercedes
  },
  {
    teamId: 'team_0002',
    teamName: 'McLaren',
    driver1Id: 'pil_0057', // Lando Norris
    driver2Id: 'pil_0062', // Oscar Piastri
    reserveDriverId: 'pil_0102', // Leonardo Fornaroli
    engineId: 'ENG-0005', // Mercedes
  },
  {
    teamId: 'team_0003',
    teamName: 'Ferrari',
    driver1Id: 'pil_0048', // Charles Leclerc
    driver2Id: 'pil_0035', // Lewis Hamilton
    reserveDriverId: 'pil_0098', // Antonio Giovinazzi
    engineId: 'ENG-0002', // Ferrari
  },
  {
    teamId: 'team_0004',
    teamName: 'Red Bull Racing',
    driver1Id: 'pil_0078', // Max Verstappen
    driver2Id: 'pil_0034', // Isack Hadjar
    reserveDriverId: 'pil_0074', // Yuki Tsunoda
    engineId: 'ENG-0003', // Ford
  },
  {
    teamId: 'team_0005',
    teamName: 'Aston Martin',
    driver1Id: 'pil_0002', // Fernando Alonso
    driver2Id: 'pil_0072', // Lance Stroll
    reserveDriverId: 'pil_0112', // Jak Crawford
    engineId: 'ENG-0004', // Honda
  },
  {
    teamId: 'team_0006',
    teamName: 'Audi',
    driver1Id: 'pil_0038', // Nico Hülkenberg
    driver2Id: 'pil_0009', // Gabriel Bortoleto
    reserveDriverId: 'pil_0021', // Jack Doohan
    engineId: 'ENG-0001', // Audi
  },
  {
    teamId: 'team_0007',
    teamName: 'Williams',
    driver1Id: 'pil_0070', // Carlos Sainz
    driver2Id: 'pil_0001', // Alex Albon
    reserveDriverId: 'pil_0111', // Luke Browning
    engineId: 'ENG-0005', // Mercedes
  },
  {
    teamId: 'team_0008',
    teamName: 'Racing Bulls',
    driver1Id: 'pil_0047', // Liam Lawson
    driver2Id: 'pil_0049', // Arvid Lindblad
    reserveDriverId: 'pil_0099', // Ayumi Iwasa
    engineId: 'ENG-0003', // Ford
  },
  {
    teamId: 'team_0009',
    teamName: 'Haas',
    driver1Id: 'pil_0058', // Esteban Ocon
    driver2Id: 'pil_0005', // Oliver Bearman
    reserveDriverId: 'pil_0013', // Rafael Câmara
    engineId: 'ENG-0002', // Ferrari
  },
  {
    teamId: 'team_0010',
    teamName: 'Alpine',
    driver1Id: 'pil_0031', // Pierre Gasly
    driver2Id: 'pil_0016', // Franco Colapinto
    reserveDriverId: 'pil_0129', // Paul Aron
    engineId: 'ENG-0005', // Mercedes
  },
  {
    teamId: 'team_0011',
    teamName: 'Cadillac',
    driver1Id: 'pil_0064', // Sergio Pérez
    driver2Id: 'pil_0010', // Valtteri Bottas
    reserveDriverId: 'pil_0081', // Guanyu Zhou
    engineId: 'ENG-0002', // Ferrari
  },
] as const

/**
 * Política de pontuação da Challenger.
 * 10-8-6-5-4-3-2-1, sem Sprint, sem bônus de pole e sem bônus de volta rápida.
 */
export const CHALLENGER_SCORING = {
  gpPoints: [10, 8, 6, 5, 4, 3, 2, 1],
  sprintPoints: [] as number[],
  sprintEnabled: false,
  poleBonus: 0,
  fastestLapBonus: 0,
} as const

/** Número de provas da Challenger. */
export const CHALLENGER_ROUNDS_COUNT = 12

/**
 * A Challenger corre nas etapas PARES do calendário da F1 (2, 4, 6, ... 24).
 * Com 24 etapas isso dá exatamente 12 provas, uma a cada duas etapas da F1 —
 * ou seja, junto com a F1 e não no lugar dela.
 */
export function challengerF1Rounds(totalF1Rounds: number): number[] {
  const out: number[] = []
  for (let r = 2; r <= totalF1Rounds; r += 2) out.push(r)
  return out
}

/**
 * Valida a escalação da Challenger contra o catálogo real.
 * Mesmas regras da Carreira Rápida: existe no catálogo, sem piloto repetido,
 * sem equipe repetida, sem o mesmo piloto nos dois carros.
 */
export interface ChallengerValidationIssue {
  severity: 'ERROR' | 'WARNING'
  code: string
  message: string
}

export function validateChallengerPreset(catalog: {
  teamIds: readonly string[]
  driverIds: readonly string[]
  engineIds: readonly string[]
}): ChallengerValidationIssue[] {
  const issues: ChallengerValidationIssue[] = []
  const teamSet = new Set(catalog.teamIds)
  const driverSet = new Set(catalog.driverIds)
  const engineSet = new Set(catalog.engineIds)

  const usadosEquipe = new Set<string>()
  const usadosPiloto = new Map<string, string>()

  for (const l of CHALLENGER_2026_LINEUP) {
    if (!teamSet.has(l.teamId)) {
      issues.push({
        severity: 'ERROR',
        code: 'TEAM_NOT_IN_CATALOG',
        message: `Equipe ${l.teamId} (${l.teamName}) não existe no catálogo.`,
      })
    }
    if (usadosEquipe.has(l.teamId)) {
      issues.push({
        severity: 'ERROR',
        code: 'DUPLICATE_TEAM',
        message: `Equipe ${l.teamId} aparece mais de uma vez na Challenger.`,
      })
    }
    usadosEquipe.add(l.teamId)

    if (!engineSet.has(l.engineId)) {
      issues.push({
        severity: 'ERROR',
        code: 'ENGINE_NOT_IN_CATALOG',
        message: `Motor ${l.engineId} da equipe ${l.teamName} não existe no catálogo.`,
      })
    }

    const vagas: Array<[string, string]> = [
      ['titular 1', l.driver1Id],
      ['titular 2', l.driver2Id],
      ['reserva', l.reserveDriverId],
    ]
    for (const [rotulo, driverId] of vagas) {
      if (!driverSet.has(driverId)) {
        issues.push({
          severity: 'ERROR',
          code: 'DRIVER_NOT_IN_CATALOG',
          message: `${rotulo} da equipe ${l.teamName}: piloto ${driverId} não existe no catálogo.`,
        })
        continue
      }
      const anterior = usadosPiloto.get(driverId)
      if (anterior) {
        issues.push({
          severity: 'ERROR',
          code: 'DUPLICATE_DRIVER',
          message: `Piloto ${driverId} ocupa vaga em ${anterior} e em ${l.teamName} (${rotulo}).`,
        })
      } else {
        usadosPiloto.set(driverId, `${l.teamName} (${rotulo})`)
      }
    }

    if (l.driver1Id === l.driver2Id) {
      issues.push({
        severity: 'ERROR',
        code: 'SAME_DRIVER_BOTH_CARS',
        message: `Equipe ${l.teamName} tem o mesmo piloto nos dois carros.`,
      })
    }
  }

  if (CHALLENGER_2026_LINEUP.length !== 22) {
    issues.push({
      severity: 'ERROR',
      code: 'WRONG_TEAM_COUNT',
      message: `A Challenger deve ter 22 equipes (encontrado ${CHALLENGER_2026_LINEUP.length}).`,
    })
  }

  // Catálogo conferido: as 22 equipes são team_0012..team_0033.
  const faltamNoCatalogo = CHALLENGER_2026_LINEUP.filter(
    (l) => !teams.some((t) => t.id === l.teamId),
  )
  if (faltamNoCatalogo.length > 0) {
    issues.push({
      severity: 'WARNING',
      code: 'CATALOG_LOOKUP',
      message: `${faltamNoCatalogo.length} equipe(s) não resolvida(s) em src/data/game.ts.`,
    })
  }
  const motoresFaltando = CHALLENGER_2026_LINEUP.filter(
    (l) => !engines.some((e) => e.id === l.engineId),
  )
  if (motoresFaltando.length > 0) {
    issues.push({
      severity: 'WARNING',
      code: 'ENGINE_LOOKUP',
      message: `${motoresFaltando.length} motor(es) não resolvido(s) em src/data/game.ts.`,
    })
  }

  return issues
}
