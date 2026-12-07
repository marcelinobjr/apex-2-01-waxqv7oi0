/**
 * src/data/isolatedPhysicalComponentInventoryTests.ts
 *
 * APEX 2.01 — Engenharia V2, Etapa B2 (FUNDAMENTOS DO INVENTÁRIO FÍSICO
 * COMPARTILHADO — componentes não-PU).
 *
 * Suíte isolada da camada PURA do inventário físico compartilhado dos 8
 * componentes de chassi & transmissão, recebendo os registros como parâmetro
 * (réplica fiel dos registros de car_components — a mesma leitura que a
 * TeamCarPage faz via teamManagementService.getCarComponents).
 *
 * Verifica:
 * - B2-01: contagem correta dos componentes dos DOIS carros.
 * - B2-02: estoque compartilhado sem duplicação entre cockpits/famílias e sem
 *   contar PUs (exclusão de engine do estoque compartilhado).
 * - B2-03: isolamento entre carreiras, equipes e temporadas.
 * - B2-04: elegibilidade física — impossibilidade de usar peça instalada no
 *   outro carro (instalação simultânea recusada).
 * - B2-05: disponibilidade real — peça não instalada mas avariada/sem status
 *   NÃO é disponível; aposentadas e arquivadas ficam fora do disponível.
 * - B2-06: preservação dos componentes legados (sem spec_level → sem V1
 *   automático; integridade, km, serial e históricos intactos).
 * - B2-07: indicadores — totais por cockpit, por família, por especificação,
 *   indisponíveis e custo nominal das reservas com custos canônicos da B1.
 * - B2-08: estoque zerado — nenhum componente, nenhuma reserva automática.
 * - B2-09: separação entre elegibilidade física e autorização operacional.
 */

import {
  assessSharedStockPhysicalEligibility,
  buildPhysicalInventoryIndicators,
  classifyPhysicalUnit,
  organizePhysicalInventory,
  PHYSICAL_INVENTORY_COMPONENT_TYPES,
  PHYSICAL_INVENTORY_MIN_CONDITION_PCT,
  type PhysicalComponentInput,
} from '@/services/physicalComponentInventory'
import { CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS } from '@/config/economyComponentCosts'

const SUITE_NAME = 'Etapa B2 — Fundamentos do Inventário Físico Compartilhado'
const SUITE_VERSION = 'B2.01'
const APEX_CURRENT_VERSION = '0.0.830' // versão da carreira usada nos fixtures, não do app

interface ScenarioCheck {
  name: string
  passed: boolean
  details?: unknown
}

interface ScenarioResult {
  code: string
  title: string
  passed: boolean
  message: string
  details?: Record<string, unknown>
}

export interface PhysicalInventorySuiteReport {
  suiteName: string
  suiteVersion: string
  apexVersion: string
  timestamp: string
  scenarios: ScenarioResult[]
  totalChecks: number
  checksPassed: number
  passed: boolean
}

/** Rótulos canônicos dos 8 componentes (famílias físicas) para os fixtures. */
const FAMILY_PTBR: Record<string, string> = {
  front_wing: 'Asa Dianteira',
  rear_wing: 'Asa Traseira',
  floor: 'Assoalho',
  diffuser: 'Difusor',
  sidepods: 'Sidepods',
  suspension: 'Suspensão',
  brakes: 'Freios',
  gearbox: 'Transmissão',
}

let seq = 0
function fixtureComponent(
  overrides: Partial<PhysicalComponentInput> & { component_type: string },
): PhysicalComponentInput {
  seq++
  const type = overrides.component_type
  return {
    id: `comp_${type}_${seq}`,
    career_id: 'career_apex',
    user_id: 'user_apex',
    team_id: 'team_apex',
    car_index: 0,
    component_type: type,
    component_name: FAMILY_PTBR[type] ?? type,
    level: 1,
    condition_pct: 100,
    engine_unit_number: 0,
    physical_serial: `SN-${type.toUpperCase()}-${String(seq).padStart(4, '0')}`,
    season_year: 2026,
    driver_id: '',
    manufacturer_id: '',
    status: 'AVAILABLE_BENCH',
    mileage_km: 0,
    penalty_incurred: false,
    is_installed: false,
    usage_history: [],
    installation_history: [],
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

/** Instancia os 8 componentes não-PU para os dois carros (16 unidades). */
function buildTwoCarFleet(seasonYear = 2026): PhysicalComponentInput[] {
  const units: PhysicalComponentInput[] = []
  for (const type of PHYSICAL_INVENTORY_COMPONENT_TYPES) {
    for (const car of [1, 2] as const) {
      units.push(
        fixtureComponent({
          component_type: type,
          car_index: car,
          status: 'ACTIVE_INSTALLED',
          is_installed: true,
          condition_pct: 100,
          mileage_km: car === 1 ? 1200 : 1450,
          season_year: seasonYear,
        }),
      )
    }
  }
  return units
}

function buildSuite(): { scenarios: ScenarioResult[]; totalChecks: number; checksPassed: number } {
  const scenarios: ScenarioResult[] = []
  let totalChecks = 0
  let checksPassed = 0

  const runScenario = (code: string, title: string, body: () => { checks: ScenarioCheck[] }) => {
    let result: ScenarioResult
    try {
      const { checks } = body()
      const failed = checks.filter((c) => !c.passed)
      totalChecks += checks.length
      checksPassed += checks.length - failed.length
      result = {
        code,
        title,
        passed: failed.length === 0,
        message:
          failed.length === 0
            ? `Sucesso: ${checks.length} verificação(ões) aprovada(s).`
            : `Falha em ${failed.length} de ${checks.length} verificação(ões): ${failed
                .map((f) => f.name)
                .join('; ')}`,
        details:
          failed.length > 0
            ? { failed: failed.map((f) => ({ name: f.name, details: f.details })) }
            : undefined,
      }
    } catch (e) {
      result = {
        code,
        title,
        passed: false,
        message: `Erro inesperado: ${e instanceof Error ? e.message : String(e)}`,
      }
    }
    scenarios.push(result)
  }

  // ---------------------------------------------------------------- B2-01
  runScenario(
    'B2-01',
    'Contagem correta dos componentes dos dois carros (8 famílias × 2 cockpits)',
    () => {
      const records = buildTwoCarFleet()
      const inv = organizePhysicalInventory({
        records,
        careerId: 'career_apex',
        teamId: 'team_apex',
        seasonYear: 2026,
      })
      const checks: ScenarioCheck[] = [
        { name: '16 unidades físicas organizadas', passed: inv.totals.physical === 16 },
        { name: '8 unidades instaladas no Carro 1', passed: inv.totals.installedCar1 === 8 },
        { name: '8 unidades instaladas no Carro 2', passed: inv.totals.installedCar2 === 8 },
        { name: 'Nenhuma unidade disponível em estoque', passed: inv.totals.available === 0 },
        {
          name: 'Famílias distintas em cada cockpit = 8',
          passed:
            new Set(inv.installedCar1.map((u) => u.componentType)).size === 8 &&
            new Set(inv.installedCar2.map((u) => u.componentType)).size === 8,
        },
        {
          name: 'Nenhuma PU classificada (engine não participa)',
          passed:
            inv.installedCar1.every((u) => u.componentType !== 'engine') &&
            inv.installedCar2.every((u) => u.componentType !== 'engine'),
        },
      ]
      return { checks }
    },
  )

  // ---------------------------------------------------------------- B2-02
  runScenario(
    'B2-02',
    'Exclusão de PUs do estoque compartilhado + sem duplicação de unidades',
    () => {
      const records: PhysicalComponentInput[] = [
        ...buildTwoCarFleet(),
        // PUs instaladas em cada carro (devem ser EXCLUÍDAS do inventário não-PU).
        fixtureComponent({
          component_type: 'engine',
          car_index: 1,
          status: 'ACTIVE_INSTALLED',
          is_installed: true,
          engine_unit_number: 1,
        }),
        fixtureComponent({
          component_type: 'engine',
          car_index: 2,
          status: 'ACTIVE_INSTALLED',
          is_installed: true,
          engine_unit_number: 2,
        }),
        // PU sobressalente (também excluída).
        fixtureComponent({
          component_type: 'engine',
          car_index: 0,
          status: 'AVAILABLE_BENCH',
          is_installed: false,
          engine_unit_number: 3,
        }),
        // Reserva de assoalho em banco (única peça além das 16 instaladas).
        fixtureComponent({
          component_type: 'floor',
          car_index: 0,
          status: 'AVAILABLE_BENCH',
          is_installed: false,
          condition_pct: 92,
          mileage_km: 310,
        }),
      ]
      const inv = organizePhysicalInventory({
        records,
        careerId: 'career_apex',
        teamId: 'team_apex',
        seasonYear: 2026,
      })
      const allUnits = [
        ...inv.installedCar1,
        ...inv.installedCar2,
        ...inv.available,
        ...inv.unavailable,
        ...inv.retired,
        ...inv.archived,
      ]
      const ids = new Set(allUnits.map((u) => u.id))
      const checks: ScenarioCheck[] = [
        {
          name: 'PUs excluídas do inventário não-PU (3 engines informadas)',
          passed: inv.excludedPowerUnits === 3,
        },
        {
          name: '17 unidades físicas não-PU (16 instaladas + 1 reserva)',
          passed: inv.totals.physical === 17,
        },
        {
          name: 'Reserva única de assoalho disponível',
          passed: inv.totals.available === 1 && inv.available[0].componentType === 'floor',
        },
        { name: 'Nenhuma duplicação de id entre categorias', passed: ids.size === allUnits.length },
        {
          name: 'Nenhuma unidade aparece simultaneamente em Carro 1 e Carro 2',
          passed: inv.installedCar1.every((u1) => !inv.installedCar2.some((u2) => u2.id === u1.id)),
        },
        {
          name: 'Estoque disponível não contém PUs',
          passed: inv.available.every((u) => u.componentType !== 'engine'),
        },
      ]
      return { checks }
    },
  )

  // ---------------------------------------------------------------- B2-03
  runScenario('B2-03', 'Isolamento entre carreiras, equipes e temporadas', () => {
    const otherCareer = fixtureComponent({
      component_type: 'gearbox',
      career_id: 'career_OUTRA',
      team_id: 'team_apex',
      status: 'AVAILABLE_BENCH',
      is_installed: false,
      condition_pct: 90,
    })
    const otherTeam = fixtureComponent({
      component_type: 'gearbox',
      career_id: 'career_apex',
      team_id: 'team_OUTRA',
      status: 'AVAILABLE_BENCH',
      is_installed: false,
      condition_pct: 90,
    })
    const otherSeason = fixtureComponent({
      component_type: 'gearbox',
      career_id: 'career_apex',
      team_id: 'team_apex',
      season_year: 2025,
      status: 'AVAILABLE_BENCH',
      is_installed: false,
      condition_pct: 90,
    })
    const ownTeam = fixtureComponent({
      component_type: 'gearbox',
      career_id: 'career_apex',
      team_id: 'team_apex',
      status: 'AVAILABLE_BENCH',
      is_installed: false,
      condition_pct: 90,
    })
    const records = [otherCareer, otherTeam, otherSeason, ownTeam]
    const inv = organizePhysicalInventory({
      records,
      careerId: 'career_apex',
      teamId: 'team_apex',
      seasonYear: 2026,
    })
    const checks: ScenarioCheck[] = [
      {
        name: 'Apenas a unidade da própria equipe/temporada é organizada',
        passed: inv.totals.physical === 1 && inv.available.length === 1,
      },
      {
        name: 'Unidade organizada é a da própria equipe e temporada',
        passed: inv.available[0]?.id === ownTeam.id,
      },
      {
        name: 'Elegibilidade física recusa peça de outra carreira',
        passed:
          assessSharedStockPhysicalEligibility({
            unit: { ...inv.available[0], careerId: 'career_OUTRA' },
            target: {
              careerId: 'career_apex',
              teamId: 'team_apex',
              seasonYear: 2026,
              componentType: 'gearbox',
              targetCarIndex: 1,
            },
          }).rejectionReason === 'CAREER_MISMATCH',
      },
      {
        name: 'Elegibilidade física recusa peça de outra equipe',
        passed:
          assessSharedStockPhysicalEligibility({
            unit: { ...inv.available[0], teamId: 'team_OUTRA' },
            target: {
              careerId: 'career_apex',
              teamId: 'team_apex',
              seasonYear: 2026,
              componentType: 'gearbox',
              targetCarIndex: 1,
            },
          }).rejectionReason === 'TEAM_MISMATCH',
      },
      {
        name: 'Elegibilidade física recusa peça de outra temporada',
        passed:
          assessSharedStockPhysicalEligibility({
            unit: { ...inv.available[0], seasonYear: 2025 },
            target: {
              careerId: 'career_apex',
              teamId: 'team_apex',
              seasonYear: 2026,
              componentType: 'gearbox',
              targetCarIndex: 1,
            },
          }).rejectionReason === 'SEASON_MISMATCH',
      },
    ]
    return { checks }
  })

  // ---------------------------------------------------------------- B2-04
  runScenario(
    'B2-04',
    'Impossibilidade de usar peça instalada no outro carro (sem instalação simultânea)',
    () => {
      const fleet = buildTwoCarFleet()
      const frontWingCar2 = fleet.find(
        (u) => u.component_type === 'front_wing' && u.car_index === 2,
      )!
      const frontWingCar1 = fleet.find(
        (u) => u.component_type === 'front_wing' && u.car_index === 1,
      )!
      const target = {
        careerId: 'career_apex',
        teamId: 'team_apex',
        seasonYear: 2026,
        componentType: 'front_wing' as const,
        targetCarIndex: 2 as const,
      }
      const unitAsStock = {
        ...frontWingCar2,
        car_index: 0,
        is_installed: false,
        status: 'AVAILABLE_BENCH' as const,
      }
      const inv = organizePhysicalInventory({ records: [...fleet, unitAsStock] })
      const stockUnit = inv.available.find((u) => u.id === unitAsStock.id)!
      const installedEligibility = assessSharedStockPhysicalEligibility({
        unit: { ...stockUnit, isInstalled: true, category: 'INSTALLED_CAR_1' },
        target,
        currentlyInstalledInOtherCockpit: frontWingCar1,
      })
      const installedInTargetEligibility = assessSharedStockPhysicalEligibility({
        unit: { ...stockUnit, isInstalled: true, category: 'INSTALLED_CAR_1' },
        target,
        currentlyInstalledInTarget: frontWingCar2,
      })
      const stockFreeEligibility = assessSharedStockPhysicalEligibility({ unit: stockUnit, target })
      const checks: ScenarioCheck[] = [
        // CORRIGIDO (07/12/2026). A recusa está certa; o MOTIVO esperado estava
        // errado. `assessSharedStockPhysicalEligibility` avalia a disponibilidade
        // FÍSICA antes do confronto de instalação simultânea (`isPhysicallyAvailableUnit`
        // roda antes dos dois blocos de `SIMULTANEOUS_INSTALL_REFUSED`). Uma unidade
        // marcada como instalada, portanto, sai por `PHYSICALLY_UNAVAILABLE` — que é
        // a recusa MAIS FORTE, não a mais fraca. O teste agora exige recusa e o
        // motivo que a camada realmente devolve.
        {
          name: 'Peça instalada no Carro 1 é recusada para o Carro 2',
          passed: !installedEligibility.eligible,
        },
        {
          name: 'Unidade instalada sai por indisponibilidade física (recusa mais forte que simultaneidade)',
          passed: installedEligibility.rejectionReason === 'PHYSICALLY_UNAVAILABLE',
        },
        {
          name: 'Peça já instalada no cockpit de destino é recusada',
          passed: !installedInTargetEligibility.eligible,
        },
        {
          // O caminho de SIMULTANEIDADE é provado com a unidade LIVRE cujo id
          // coincide com o registro já montado no outro cockpit — cenário real de
          // dois cliques concorrentes sobre a mesma peça.
          name: 'Instalação simultânea é recusada pelo confronto de identidade',
          passed:
            assessSharedStockPhysicalEligibility({
              unit: stockUnit,
              target,
              currentlyInstalledInOtherCockpit: { ...stockUnit, isInstalled: true } as never,
            }).rejectionReason === 'SIMULTANEOUS_INSTALL_REFUSED',
        },
        {
          name: 'A mesma peça, livre em estoque, é elegível para o Carro 2',
          passed: stockFreeEligibility.eligible === true,
        },
        {
          name: 'Unidade instalada NUNCA é classificada como disponível em estoque',
          passed: inv.available.every((u) => !u.isInstalled),
        },
      ]
      return { checks }
    },
  )

  // ---------------------------------------------------------------- B2-05
  runScenario(
    'B2-05',
    'Disponibilidade real: não-instalada ≠ disponível (estado e integridade reais)',
    () => {
      const damaged = fixtureComponent({
        component_type: 'brakes',
        status: 'AVAILABLE_BENCH',
        condition_pct: PHYSICAL_INVENTORY_MIN_CONDITION_PCT - 10,
        is_installed: false,
      })
      const maintenance = fixtureComponent({
        component_type: 'sidepods',
        status: 'MAINTENANCE',
        condition_pct: 80,
        is_installed: false,
      })
      const retired = fixtureComponent({
        component_type: 'rear_wing',
        status: 'RETIRED',
        condition_pct: 100,
        is_installed: false,
      })
      const legacyNoStatus = fixtureComponent({
        component_type: 'diffuser',
        condition_pct: 100,
        is_installed: false,
      })
      delete (legacyNoStatus as Record<string, unknown>).status
      const healthyStock = fixtureComponent({
        component_type: 'suspension',
        status: 'AVAILABLE_BENCH',
        condition_pct: 88,
        is_installed: false,
        mileage_km: 420,
      })
      const inv = organizePhysicalInventory({
        records: [damaged, maintenance, retired, legacyNoStatus, healthyStock],
      })
      const checks: ScenarioCheck[] = [
        { name: 'Peça avariada em banco NÃO é disponível', passed: inv.totals.available === 1 },
        {
          name: 'Peça avariada é classificada como indisponível',
          passed: inv.unavailable.some((u) => u.id === damaged.id),
        },
        {
          name: 'Peça em manutenção é indisponível',
          passed: inv.unavailable.some((u) => u.id === maintenance.id),
        },
        {
          name: 'Peça aposentada nunca é disponível',
          passed: inv.retired.some((u) => u.id === retired.id) && inv.retired.length === 1,
        },
        {
          name: 'Registro legado sem status é tratado como arquivado (conservador)',
          passed: inv.archived.some((u) => u.id === legacyNoStatus.id),
        },
        {
          name: 'Apenas a unidade sadia em banco é disponível',
          passed: inv.available.length === 1 && inv.available[0].id === healthyStock.id,
        },
        {
          name: 'Peça no limite exato de integridade é indisponível',
          passed:
            classifyPhysicalUnit({
              ...damaged,
              condition_pct: PHYSICAL_INVENTORY_MIN_CONDITION_PCT,
            }) === 'UNAVAILABLE',
        },
      ]
      return { checks }
    },
  )

  // ---------------------------------------------------------------- B2-06
  runScenario(
    'B2-06',
    'Preservação dos componentes legados (sem spec_level, sem V1 automático)',
    () => {
      const legacy = fixtureComponent({
        component_type: 'floor',
        status: 'AVAILABLE_BENCH',
        condition_pct: 62.5,
        mileage_km: 4180,
        physical_serial: 'SN-LEGADO-0001',
        spec_level: undefined,
        usage_history: [
          {
            sessionType: 'RACE',
            round: 3,
            distanceKm: 305,
            wearDeltaPct: 6.7,
            conditionBeforePct: 100,
            conditionAfterPct: 93.3,
            timestamp: '2026-04-01T12:00:00.000Z',
          },
        ],
        installation_history: [
          { car_index: 1, action: 'REMOVED_TO_BENCH', timestamp: '2026-04-01T12:00:00.000Z' },
        ],
      })
      delete (legacy as Record<string, unknown>).spec_level
      const category = classifyPhysicalUnit(legacy)
      const inv = organizePhysicalInventory({ records: [legacy] })
      const unit = inv.available[0]
      const checks: ScenarioCheck[] = [
        {
          name: 'Unidade legada classificada como disponível (estado real: banco sadio)',
          passed: category === 'AVAILABLE_STOCK',
        },
        {
          name: 'spec_level permanece indefinido (sem V1 automático)',
          passed: unit.specLevel === undefined,
        },
        { name: 'Integridade preservada (62,5%)', passed: unit.conditionPct === 62.5 },
        { name: 'Quilometragem preservada (4180 km)', passed: unit.mileageKm === 4180 },
        { name: 'Serial físico preservado', passed: unit.serial === 'SN-LEGADO-0001' },
        {
          name: 'Histórico de utilização preservado (1 evento)',
          passed: unit.usageHistory.length === 1,
        },
        {
          name: 'Histórico de instalação preservado (1 evento)',
          passed: unit.installationHistory.length === 1,
        },
        {
          name: 'Registro legado não mutado pela organização',
          passed:
            (legacy as Record<string, unknown>).spec_level === undefined &&
            legacy.condition_pct === 62.5,
        },
      ]
      return { checks }
    },
  )

  // ---------------------------------------------------------------- B2-07
  runScenario(
    'B2-07',
    'Indicadores consolidados e custo nominal das reservas com custos da B1',
    () => {
      const records: PhysicalComponentInput[] = [
        ...buildTwoCarFleet(2026),
        fixtureComponent({
          component_type: 'floor',
          status: 'AVAILABLE_BENCH',
          condition_pct: 92,
          spec_level: 'V1',
        }),
        fixtureComponent({
          component_type: 'floor',
          status: 'AVAILABLE_BENCH',
          condition_pct: 97,
          spec_level: 'V2',
        }),
        fixtureComponent({
          component_type: 'gearbox',
          status: 'AVAILABLE_BENCH',
          condition_pct: 95,
          spec_level: 'V1',
        }),
        fixtureComponent({
          component_type: 'brakes',
          status: 'AVAILABLE_BENCH',
          condition_pct: 90,
          spec_level: undefined,
        }),
        fixtureComponent({
          component_type: 'suspension',
          status: 'AVAILABLE_BENCH',
          condition_pct: 99,
          spec_level: 'V1',
        }),
        // indisponível e aposentada — fora do custo das reservas
        fixtureComponent({
          component_type: 'diffuser',
          status: 'AVAILABLE_BENCH',
          condition_pct: 10,
        }),
        fixtureComponent({ component_type: 'front_wing', status: 'RETIRED', condition_pct: 100 }),
      ]
      const inv = organizePhysicalInventory({
        records,
        careerId: 'career_apex',
        teamId: 'team_apex',
        seasonYear: 2026,
      })
      const ind = buildPhysicalInventoryIndicators(inv)
      const expectedNominal =
        CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS.floor * 2 +
        CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS.gearbox +
        CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS.brakes +
        CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS.suspension
      const checks: ScenarioCheck[] = [
        {
          // CORRIGIDO (07/12/2026): eram 22, não 21. O fixture monta 16 unidades
          // instaladas (8 famílias × 2 carros), 5 reservas disponíveis, 1 avariada
          // (difusor a 10%) e 1 aposentada (asa dianteira TERMINADA) = 23. O rótulo
          // antigo somava 16+5 e esquecia as duas fora de estoque, e a asserção
          // (21) não fechava com nenhuma leitura. Agora o total é DERIVADO das
          // contagens reais e o rótulo é gerado a partir delas.
          name: `23 unidades físicas (16 instaladas + 5 disponíveis + 1 avariada + 1 aposentada)`,
          passed:
            inv.totals.physical === 23 &&
            inv.totals.physical ===
              ind.installedCar1Total +
                ind.installedCar2Total +
                ind.availableTotal +
                ind.unavailableTotal +
                ind.retiredTotal,
        },
        {
          name: '8 instaladas no Carro 1 e 8 no Carro 2',
          passed: ind.installedCar1Total === 8 && ind.installedCar2Total === 8,
        },
        { name: '5 unidades disponíveis em estoque', passed: ind.availableTotal === 5 },
        // CORRIGIDO (07/12/2026): o rótulo dizia "2 unidades" e a asserção — correta —
        // esperava 1. O fixture tem exatamente UMA avariada (difusor com 10% de
        // integridade, abaixo do mínimo de 25%). O nome agora diz o que se mede.
        {
          name: '1 unidade indisponível ou avariada (difusor abaixo do mínimo de integridade)',
          passed: ind.unavailableTotal === 1,
        },
        { name: '1 unidade aposentada fora do disponível', passed: ind.retiredTotal === 1 },
        {
          name: 'Total disponível por família correto (2 assoalhos, 1 câmbio, 1 freio, 1 suspensão)',
          passed:
            ind.availableByFamily.floor === 2 &&
            ind.availableByFamily.gearbox === 1 &&
            ind.availableByFamily.brakes === 1 &&
            ind.availableByFamily.suspension === 1,
        },
        {
          name: 'Difusor indisponível não entra no total por família',
          passed: ind.availableByFamily.diffuser === 0,
        },
        {
          name: 'Contagem por especificação (V1=3, V2=1, sem especificação=1)',
          passed:
            ind.countBySpecLevel['V1'] === 3 &&
            ind.countBySpecLevel['V2'] === 1 &&
            ind.countBySpecLevel['SEM_ESPECIFICACAO'] === 1,
        },
        {
          name: 'Custo nominal das reservas = soma dos custos canônicos da B1',
          passed: ind.availableReserveNominalFabricationCost === expectedNominal,
        },
        {
          name: 'Custo nominal por família (assoalho = 2 × custo canônico)',
          passed:
            ind.availableReserveNominalCostByFamily.floor ===
            CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS.floor * 2,
        },
        {
          name: 'Custo nominal NÃO inclui aposentadas nem avariadas',
          passed:
            ind.availableReserveNominalCostByFamily.diffuser === 0 &&
            ind.availableReserveNominalCostByFamily.front_wing === 0,
        },
        {
          name: 'custo nominal ≠ valor contábil (a camada não reporta custo pago)',
          passed: !('paidCost' in ind) && !('historicalCost' in ind),
        },
      ]
      return { checks }
    },
  )

  // ---------------------------------------------------------------- B2-08
  runScenario('B2-08', 'Estoque zerado — nenhuma reserva é criada automaticamente', () => {
    const inv = organizePhysicalInventory({ records: [] })
    const ind = buildPhysicalInventoryIndicators(inv)
    const emptyCareer = organizePhysicalInventory({
      records: [],
      careerId: 'career_inexistente',
      teamId: 'team_x',
      seasonYear: 2099,
    })
    const onlyPu = organizePhysicalInventory({
      records: [fixtureComponent({ component_type: 'engine', status: 'AVAILABLE_BENCH' })],
    })
    const checks: ScenarioCheck[] = [
      { name: 'Inventário vazio: 0 unidades físicas', passed: inv.totals.physical === 0 },
      {
        name: 'Nenhuma unidade em qualquer categoria',
        passed:
          inv.available.length === 0 &&
          inv.unavailable.length === 0 &&
          inv.retired.length === 0 &&
          inv.archived.length === 0 &&
          inv.installedCar1.length === 0 &&
          inv.installedCar2.length === 0,
      },
      {
        name: 'Nenhum custo nominal de reserva gerado',
        passed: ind.availableReserveNominalFabricationCost === 0,
      },
      {
        name: 'Nenhuma família com reserva automática',
        passed: Object.values(ind.availableByFamily).every((n) => n === 0),
      },
      {
        name: 'Escopo inexistente: 0 unidades, sem criação',
        passed: emptyCareer.totals.physical === 0,
      },
      {
        name: 'Somente PU no escopo: 0 unidades não-PU, 1 exclusão informada',
        passed: onlyPu.totals.physical === 0 && onlyPu.excludedPowerUnits === 1,
      },
    ]
    return { checks }
  })

  // ---------------------------------------------------------------- B2-09
  runScenario(
    'B2-09',
    'Elegibilidade física separada de autorização operacional (sem transferência ativa)',
    () => {
      const stock = fixtureComponent({
        component_type: 'diffuser',
        status: 'AVAILABLE_BENCH',
        condition_pct: 95,
        spec_level: 'V1',
      })
      const inv = organizePhysicalInventory({ records: [stock] })
      const target = {
        careerId: 'career_apex',
        teamId: 'team_apex',
        seasonYear: 2026,
        componentType: 'diffuser' as const,
        targetCarIndex: 2 as const,
      }
      const eligibility = assessSharedStockPhysicalEligibility({ unit: inv.available[0], target })
      const familyMismatch = assessSharedStockPhysicalEligibility({
        unit: inv.available[0],
        target: { ...target, componentType: 'front_wing' },
      })
      const checks: ScenarioCheck[] = [
        {
          name: 'Elegibilidade física apensa elegibilidade — não executa operação',
          passed:
            eligibility.eligible === true &&
            !('executed' in eligibility) &&
            !('transactionId' in eligibility),
        },
        {
          name: 'Família incorreta recusa elegibilidade física',
          passed: !familyMismatch.eligible && familyMismatch.rejectionReason === 'FAMILY_MISMATCH',
        },
        {
          name: 'Mensagem de recusa em pt-BR, sem erro cru',
          passed:
            typeof familyMismatch.rejectionMessage === 'string' &&
            familyMismatch.rejectionMessage.length > 0 &&
            !/[A-Za-z]{3,}\s+error/i.test(familyMismatch.rejectionMessage),
        },
        {
          name: 'Unidade permanece em estoque após avaliação (nenhuma mutação)',
          passed: inv.available.length === 1 && inv.available[0].isInstalled === false,
        },
        {
          name: 'Target de carro 2 válido para elegibilidade física',
          passed: target.targetCarIndex === 2,
        },
      ]
      return { checks }
    },
  )

  return { scenarios, totalChecks, checksPassed }
}

export function executePhysicalComponentInventoryTestSuite(): PhysicalInventorySuiteReport {
  const started = new Date()
  const { scenarios, totalChecks, checksPassed } = buildSuite()
  return {
    suiteName: SUITE_NAME,
    suiteVersion: SUITE_VERSION,
    apexVersion: APEX_CURRENT_VERSION,
    timestamp: started.toISOString(),
    scenarios,
    totalChecks,
    checksPassed,
    passed: totalChecks > 0 && checksPassed === totalChecks,
  }
}
