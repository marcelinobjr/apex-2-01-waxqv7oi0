/**
 * rapidCareerPreset — Carreira Rápida 2026 (ENTREGA-02)
 *
 * A escalação aprovada pelo proprietário, escrita como DADO ligado a
 * identificadores permanentes do catálogo.
 *
 * REGRAS QUE ESTE ARQUIVO RESPEITA (exigência explícita do dono):
 *   - NUNCA usar posição em array, recorte de lista (`slice(0,24)`) ou nome
 *     como identificador de negócio. Tudo aqui é `team_XXXX`, `pil_XXXX` e
 *     `ENG-XXXX`.
 *   - A identidade permanente é a do catálogo (`src/data/game.ts` e
 *     `src/data/driversData.ts`), que tem 33 equipes, 188 pilotos e 11 motores.
 *   - O nome aparece apenas para LEITURA HUMANA e para conferência; o motor do
 *     jogo usa o id.
 *
 * FONTE: decisão do proprietário na Entrega 2 (tabela de 11 equipes).
 * Os nomes canônicos do catálogo diferem em dois casos e foram conferidos
 * nominalmente, não por aproximação:
 *   'Alexander Albon'  -> catálogo: pil_0001 'Alex Albon'
 *   'Guanyu Zhou'      -> catálogo: pil_0081 'Zhou Guanyu'
 */

/** Uma vaga de escalação: titular 1, titular 2 e reserva, mais o motor. */
export interface PresetLineup {
  teamId: string
  /** Nome para leitura humana — NÃO é identificador. */
  teamName: string
  driver1Id: string
  driver2Id: string
  reserveDriverId: string
  engineId: string
}

/**
 * Escalação oficial da Carreira Rápida 2026 — 11 equipes, 22 titulares,
 * 11 reservas. Exatamente a tabela aprovada pelo proprietário.
 */
export const RAPID_CAREER_2026_LINEUP: readonly PresetLineup[] = [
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
    reserveDriverId: 'pil_0099', // Ayumu Iwasa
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
    reserveDriverId: 'pil_0081', // Zhou Guanyu (catálogo usa esta ordem)
    engineId: 'ENG-0002', // Ferrari
  },
] as const

/** IDs de equipe participantes da Carreira Rápida, derivados da tabela acima. */
export const RAPID_CAREER_2026_TEAM_IDS: readonly string[] = RAPID_CAREER_2026_LINEUP.map(
  (l) => l.teamId,
)

/**
 * Circuitos com Sprint no calendário 2026 aprovado.
 * Vinculados ao CIRCUITO, nunca à posição no calendário.
 */
export const RAPID_CAREER_2026_SPRINT_CIRCUITS: readonly string[] = [
  'CIR-0002', // Shanghai International Circuit
  'CIR-0006', // Miami International Autodrome
  'CIR-0007', // Circuit Gilles-Villeneuve (Montreal)
  'CIR-0012', // Silverstone Circuit
  'CIR-0015', // Circuit Zandvoort
  'CIR-0018', // Marina Bay Street Circuit (Singapore)
]

/** Configuração esportiva aprovada da Carreira Rápida 2026. */
export const RAPID_CAREER_2026_CONFIG = {
  name: 'Carreira Rápida 2026',
  rounds: 24,
  sprints: 6,
  gpPoints: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1],
  sprintPoints: [8, 7, 6, 5, 4, 3, 2, 1],
  poleBonus: 0,
  fastestLapBonus: 0,
  engineAllocationPerDriver: 4,
  financialCapAmount: 135_000_000,
} as const

export interface PresetValidationIssue {
  severity: 'ERROR' | 'WARNING'
  code: string
  message: string
}

/**
 * Valida a escalação aprovada contra o catálogo real.
 *
 * Confere o que pode quebrar a criação da carreira:
 *   - equipe existe no catálogo;
 *   - piloto existe no catálogo;
 *   - motor existe no catálogo;
 *   - nenhum piloto em duas vagas (duplicação);
 *   - nenhuma equipe repetida.
 *
 * Devolve ERRO (bloqueia criação) ou AVISO (segue). Não lança em caso de
 * catálogo incompleto: devolve a lista, para a tela poder mostrar o que falta.
 */
export function validateRapidCareerPreset(catalog: {
  teamIds: readonly string[]
  driverIds: readonly string[]
  engineIds: readonly string[]
}): PresetValidationIssue[] {
  const issues: PresetValidationIssue[] = []
  const teamSet = new Set(catalog.teamIds)
  const driverSet = new Set(catalog.driverIds)
  const engineSet = new Set(catalog.engineIds)

  const usadosEquipe = new Set<string>()
  const usadosPiloto = new Map<string, string>() // driverId -> teamId

  for (const l of RAPID_CAREER_2026_LINEUP) {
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
        message: `Equipe ${l.teamId} aparece mais de uma vez na escalação.`,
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

  if (RAPID_CAREER_2026_LINEUP.length !== 11) {
    issues.push({
      severity: 'ERROR',
      code: 'WRONG_TEAM_COUNT',
      message: `A Carreira Rápida deve ter 11 equipes (encontrado ${RAPID_CAREER_2026_LINEUP.length}).`,
    })
  }

  return issues
}
