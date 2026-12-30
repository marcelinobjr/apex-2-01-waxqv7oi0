/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0150: IND-01 — REGULARIZAÇÃO DAS ESPECIFICAÇÕES ORIGINAIS DE FÁBRICA
 *
 * POR QUE
 * -------
 * As carreiras criadas antes do pipeline V2 de especificações nunca tiveram a
 * configuração original de fábrica registrada em `component_specifications`.
 * Sem a V1 de fábrica:
 *   - a numeração por família começa em V1 num projeto de P&D (a peça de
 *     fábrica fica invisível para o histórico);
 *   - a fabricação de peça de reposição por especificação (rota industrial
 *     convencional, `specification_id`) não tem do que partir.
 *
 * DESENHO (incremental, seguro, idempotente)
 * ------------------------------------------
 * - Para cada carreira com equipe, para cada uma das 8 famílias canônicas,
 *   cria a V1 de FÁBRICA somente se o escopo (carreira + equipe + família)
 *   NÃO tiver NENHUMA especificação. Carreiras que já têm spec (ex.: projeto
 *   V2 concluído) não recebem retroativo — a predecessora delas permanece
 *   vazia, e nada existente é alterado.
 * - SEM boost de desempenho: technical_result.outcome = 'FACTORY', gainPct 0,
 *   atributos-alvo são os de referência neutra da configuração original.
 * - SEM cobrança: nada toca caixa, teto, recibos ou inventário físico.
 * - release_state 'LIBERADA' e unit_fabrication_cost = custo canônico de
 *   fabricação da família (fonte única aprovada: floor/diffuser 300k,
 *   brakes 100k, front_wing 150k, rear_wing 120k, gearbox 450k, sidepods 200k,
 *   suspension 180k).
 * - Idempotência: reexecutar a migração (ou rodar depois o hook seed-factory)
 *   não duplica — a checagem é a mesma do hook: já existe spec no escopo?
 *
 * SEGURANÇA
 * ---------
 * - Nenhuma coleção é criada ou alterada: apenas INSERTS aditivos em
 *   `component_specifications`, respeitando os índices únicos existentes
 *   (idx_spec_version_unique inclui version_number 1 por escopo).
 * - As API rules da coleção (dono da carreira ou admin) continuam valendo.
 */

migrate(
  (app) => {
    const FAMILIAS = [
      'floor',
      'diffuser',
      'front_wing',
      'rear_wing',
      'brakes',
      'gearbox',
      'sidepods',
      'suspension',
    ]
    const LABELS = {
      floor: 'Assoalho Venturi',
      diffuser: 'Difusor Traseiro',
      front_wing: 'Asa Dianteira',
      rear_wing: 'Asa Traseira',
      brakes: 'Sistema de Freios Carbono',
      gearbox: 'Transmissão & Câmbio 8 Velocidades',
      sidepods: 'Laterais & Radiadores',
      suspension: 'Suspensão Pushrod',
    }
    const CUSTOS = {
      floor: 300000,
      diffuser: 300000,
      brakes: 100000,
      front_wing: 150000,
      rear_wing: 120000,
      gearbox: 450000,
      sidepods: 200000,
      suspension: 180000,
    }
    const ATRIBUTOS = {
      floor: ['aeroDownforce', 'aeroEfficiency'],
      diffuser: ['aeroDownforce', 'aeroEfficiency'],
      front_wing: ['aeroDownforce', 'aeroEfficiency'],
      rear_wing: ['aeroDownforce', 'aeroEfficiency'],
      sidepods: ['aeroDownforce', 'thermalManagement'],
      brakes: ['brakingPerformance'],
      gearbox: ['mechanicalGrip', 'chassisReliability'],
      suspension: ['mechanicalGrip', 'chassisBalance', 'tyrePreservation'],
    }

    const col = app.findCollectionByNameOrId('component_specifications')
    const careers = app.findRecordsByFilter('careers', 'id != ""', '-created', 500, 0)

    let criadas = 0
    let puladas = 0

    for (let i = 0; i < careers.length; i++) {
      const carreira = careers[i]
      const careerId = carreira.id
      const teamId = String(carreira.getString('managed_team_id') || '')
      if (!teamId) {
        puladas++
        continue
      }
      const dono = String(carreira.getString('user_id') || '')
      let seasonYear = Math.floor(Number(carreira.get('current_year') || 0))
      if (!seasonYear) seasonYear = Math.floor(Number(carreira.get('initial_year') || 2026))

      for (let f = 0; f < FAMILIAS.length; f++) {
        const familia = FAMILIAS[f]
        // Idempotência: escopo já tem especificação desta família? Nada a fazer.
        const existentes = app.findRecordsByFilter(
          'component_specifications',
          'career_id = {:c} && team_id = {:t} && component_type = {:f}',
          '',
          1,
          0,
          { c: careerId, t: teamId, f: familia },
        )
        if (existentes.length > 0) {
          puladas++
          continue
        }

        const agora = new Date().toISOString()
        const rec = new Record(col)
        rec.set('career_id', careerId)
        rec.set('user_id', dono)
        rec.set('team_id', teamId)
        rec.set('season_year', seasonYear)
        rec.set(
          'specification_id',
          'SPEC-' +
            careerId.substring(0, 8) +
            '-' +
            seasonYear +
            '-' +
            teamId.substring(0, 6).toUpperCase() +
            '-' +
            familia.toUpperCase() +
            '-V1',
        )
        rec.set('component_type', familia)
        rec.set('component_label', LABELS[familia])
        rec.set('version_number', 1)
        rec.set('version_label', 'V1')
        rec.set('predecessor_specification_id', '')
        rec.set('target_attributes', ATRIBUTOS[familia])
        rec.set('technical_result', {
          outcome: 'FACTORY',
          gainPct: 0,
          targetAttributes: ATRIBUTOS[familia],
          note: 'Configuração original de fábrica — regularização IND-01, referência neutra, sem ganho.',
        })
        rec.set('release_state', 'LIBERADA')
        rec.set('unit_fabrication_cost', CUSTOS[familia])
        rec.set('origin_history', [
          {
            at: agora,
            kind: 'FACTORY_BASELINE_IND01',
            description:
              'Regularização IND-01: especificação V1 da configuração original de fábrica, sem boost e sem cobrança.',
          },
        ])
        try {
          app.save(rec)
          criadas++
        } catch (_) {
          // Concorrência/índice único: escopo já regularizado — idempotente.
          puladas++
        }
      }
    }

    console.log(
      '[IND-01] regularização de especificações de fábrica: ' +
        criadas +
        ' criadas, ' +
        puladas +
        ' escopos já regulados/sem equipe.',
    )
  },

  (app) => {
    // Down: remove APENAS as V1 de fábrica marcadas com a regularização IND-01
    // e sem projeto de origem (nunca specs de projeto ou de hook).
    try {
      const regularizadas = app.findRecordsByFilter(
        'component_specifications',
        "origin_project_id = '' && version_number = 1",
        '',
        5000,
        0,
      )
      for (let i = 0; i < regularizadas.length; i++) {
        const r = regularizadas[i]
        let ehInd01 = false
        try {
          const hist = r.get('origin_history') || []
          const arr = Array.isArray(hist) ? hist : []
          for (let h = 0; h < arr.length; h++) {
            if (String((arr[h] && arr[h].kind) || '') === 'FACTORY_BASELINE_IND01') {
              ehInd01 = true
              break
            }
          }
        } catch (_) {
          ehInd01 = false
        }
        if (ehInd01) {
          try {
            app.delete(r)
          } catch (_) {}
        }
      }
    } catch (_) {}
  },
)
