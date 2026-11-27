/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0082: APEX-RESERVE-FILL-01 — Contrata o reserva das equipes da IA.
 *
 * AUTORIZADO PELO DONO em 11/11/2026: "pode contratar".
 *
 * CONTEXTO MEDIDO (11/11/2026):
 *   - 11 equipes entram no grid desta temporada (teams_config_frozen).
 *   - Apenas 1 tem reserva: a Audi, do jogador (pil_0026).
 *   - Faltam 10: Mercedes, McLaren, Ferrari, Red Bull, Aston Martin,
 *     Williams, Racing Bulls, Haas, Alpine e Toyota.
 *   - 163 pilotos livres no universo.
 *   - Caixa medido na Mercedes: US$ 7.487.494 (campo `cashBalance` do aiWallets).
 *
 * REGRAS APLICADAS:
 *   1. Só piloto livre (sem contrato ACTIVE/FUTURE em nenhuma equipe).
 *   2. Nunca piloto RETIRED.
 *   3. Salário de reserva = 35% do pretendido de titular, mínimo US$ 500 mil.
 *   4. Salário tem que caber no caixa da equipe.
 *   5. Equipe sob administração ou com gasto bloqueado não contrata.
 *   6. Um piloto por equipe, e nenhum piloto em duas equipes.
 *   7. A equipe do jogador (Audi) NÃO é tocada.
 *   8. Contrato de 1 temporada, source AI_TRANSFER, status ACTIVE.
 *
 * NADA DE DINHEIRO É INVENTADO: o salário fica registrado no contrato; a folha
 * é processada pelo fluxo financeiro próprio da carreira.
 *
 * Idempotente: se a carreira já tem 10 reservas, a migração não faz nada. Se
 * faltar alguma, contrata apenas as que faltam.
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'

    // Idempotência por recibo
    const chaveRecibo = 'RESERVE_FILL_01_' + careerId
    try {
      const ja = app.findFirstRecordByFilter(
        'career_receipts',
        'idempotency_key = "' + chaveRecibo + '"',
      )
      if (ja) {
        console.log('[0082] Recibo existente. Reservas já contratados, nada a fazer.')
        return
      }
    } catch (_) {}

    function lerJson(rec, campo) {
      let bruto = null
      try {
        bruto = rec.getString(campo)
      } catch (_) {
        bruto = null
      }
      if (!bruto) return null
      try {
        return JSON.parse(bruto)
      } catch (_) {
        return null
      }
    }

    let carreira = null
    try {
      carreira = app.findRecordById('careers', careerId)
    } catch (err) {
      console.log('[0082] carreira não encontrada: ' + err)
      return
    }

    const anoAtual = carreira.getInt('current_year') || 2026
    const dono = carreira.getString('user_id')
    const equipeJogador = carreira.getString('managed_team_id')
    const frozen = lerJson(carreira, 'teams_config_frozen') || []

    // Contratos vigentes: quem já está ocupado e quem já tem reserva
    let contratos = []
    try {
      contratos = app.findRecordsByFilter(
        'driver_contracts',
        "career_id = '" + careerId + "'",
        '',
        0,
        0,
      )
    } catch (_) {}

    const ocupados = {}
    const reservasPorEquipe = {}
    for (const ct of contratos) {
      const st = ct.getString('contract_status')
      if (st !== 'ACTIVE' && st !== 'FUTURE') continue
      const did = ct.getString('driver_id')
      const eq = ct.getString('team_id')
      ocupados[did] = true
      if (ct.getString('role') === 'RESERVE' && eq) reservasPorEquipe[eq] = did
    }

    // Ledger: carteiras, ciclo de vida e pilotos procedurais
    let ledger = {}
    try {
      const est = app.findRecordsByFilter(
        'career_state',
        "career_id = '" + careerId + "'",
        '',
        1,
        0,
      )
      if (est.length > 0) ledger = lerJson(est[0], 'contracts_ledger') || {}
    } catch (_) {}

    const carteiras = ledger.aiWallets || {}
    const lifecycles = ledger.driverLifecycles || {}
    const procedurais = ledger.generatedRookies || ledger.rookieRegistry || []

    // Pilotos e overall
    const overall = {}
    try {
      const pilotos = app.findRecordsByFilter('drivers', '', 'driver_id', 0, 0)
      for (const p of pilotos) {
        const id = p.getString('driver_id') || p.id
        overall[id] = p.getFloat('overall') || 70
      }
    } catch (_) {}
    for (const pr of procedurais) {
      const id = pr && (pr.id || pr.driverId)
      if (id && overall[id] === undefined) overall[id] = Number(pr.overall) || 65
    }

    const FATOR = 0.35
    const MINIMO = 500000
    const colContratos = app.findCollectionByNameOrId('driver_contracts')

    const feitos = []
    const pulados = []
    let contratados = 0

    for (const cfg of frozen) {
      if (!cfg || !cfg.teamId) continue
      const teamId = cfg.teamId
      if (teamId === equipeJogador) {
        pulados.push({ equipe: teamId, motivo: 'equipe do jogador' })
        continue
      }
      if (reservasPorEquipe[teamId]) {
        pulados.push({ equipe: teamId, motivo: 'ja tem reserva' })
        continue
      }

      const carteira = carteiras[teamId] || {}
      const caixa = Number(carteira.cashBalance || 0)
      if (carteira.underAdministration === true || carteira.discretionarySpendingBlocked === true) {
        pulados.push({ equipe: teamId, motivo: 'administracao ou gasto bloqueado' })
        continue
      }
      if (caixa <= 0) {
        pulados.push({ equipe: teamId, motivo: 'sem caixa registrado' })
        continue
      }

      // Melhor piloto livre que caiba no caixa
      const candidatos = []
      for (const driverId of Object.keys(overall)) {
        if (ocupados[driverId]) continue
        const lc = lifecycles[driverId]
        if (lc && lc.status === 'RETIRED') continue
        const ov = overall[driverId]
        const salario = Math.max(MINIMO, Math.round(Math.round(ov * 140000) * FATOR))
        if (salario > caixa) continue
        candidatos.push({ driverId: driverId, salario: salario, overall: ov })
      }
      candidatos.sort(function (a, b) {
        return b.overall - a.overall
      })

      if (candidatos.length === 0) {
        pulados.push({ equipe: teamId, motivo: 'nenhum piloto livre dentro do caixa' })
        continue
      }

      const escolhido = candidatos[0]
      try {
        const rec = new Record(colContratos)
        rec.set('career_id', careerId)
        rec.set('user_id', dono)
        rec.set('driver_id', escolhido.driverId)
        rec.set('team_id', teamId)
        rec.set('role', 'RESERVE')
        rec.set('start_season', anoAtual)
        rec.set('end_season', anoAtual)
        rec.set('salary_annual', escolhido.salario)
        rec.set('signing_bonus', 0)
        rec.set('buyout_clause', Math.round(escolhido.salario * 0.5))
        rec.set('contract_status', 'ACTIVE')
        rec.set('source', 'AI_TRANSFER')
        rec.set('signed_at', new Date().toISOString())
        app.save(rec)

        ocupados[escolhido.driverId] = true
        contratados++
        feitos.push({
          equipe: teamId,
          piloto: escolhido.driverId,
          salario: escolhido.salario,
          overall: escolhido.overall,
          caixaEquipe: caixa,
          contratoId: rec.id,
        })
      } catch (err) {
        pulados.push({ equipe: teamId, motivo: 'erro ao gravar: ' + String(err) })
      }
    }

    // Recibo com o resultado completo
    try {
      const colRec = app.findCollectionByNameOrId('career_receipts')
      const rec = new Record(colRec)
      rec.set('career_id', careerId)
      rec.set('user_id', dono)
      rec.set('action_type', 'RESERVE_FILL')
      rec.set('idempotency_key', chaveRecibo)
      rec.set('status', 'EXECUTED')
      rec.set('payload', {
        action: 'APEX-RESERVE-FILL-01',
        ano: anoAtual,
        contratados: contratados,
        contratos: feitos,
        pulados: pulados,
        executadoEm: new Date().toISOString(),
      })
      app.save(rec)
    } catch (err) {
      console.log('[0082] recibo não gravado: ' + err)
    }

    console.log(
      '[0082] RESERVE-FILL concluído. Contratados: ' +
        contratados +
        ' | pulados: ' +
        pulados.length +
        ' | equipe do jogador preservada: ' +
        equipeJogador,
    )
  },
  (app) => {
    // Down: remove apenas os contratos de reserva criados por esta migração,
    // identificados pelo recibo. Nada mais é tocado.
    const careerId = 'dz6x70tw5ce3vbr'
    try {
      const rec = app.findFirstRecordByFilter(
        'career_receipts',
        'idempotency_key = "RESERVE_FILL_01_' + careerId + '"',
      )
      const payload = rec.get('payload') || {}
      const lista = payload.contratos || []
      for (const c of lista) {
        if (!c.contratoId) continue
        try {
          app.delete(app.findRecordById('driver_contracts', c.contratoId))
        } catch (_) {}
      }
      app.delete(rec)
      console.log('[0082] down: ' + lista.length + ' contratos de reserva removidos.')
    } catch (_) {
      console.log('[0082] down: recibo não encontrado, nada a reverter.')
    }
  },
)
