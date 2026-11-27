/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0117: CONTRACT-SLOT-EXCLUSIVE-02 — completa deslocamentos da 0116.
 *
 * A migração 0116 apenas ENCERROU contratos duplicados em vaga de titular
 * (contract_status TERMINATED + termination_reason CONTRACT-SLOT-EXCLUSIVE-01).
 * Ficou faltando o restante da regra de negócio, hoje implementada no cliente
 * (driverMarketService.enforceSlotExclusivity): multa rescisória, recibo
 * canônico e sincronização de grade.
 *
 * O QUE ESTA MIGRAÇÃO FAZ (idempotente, reexecutar é no-op)
 * ---------------------------------------------------------
 * Para cada contrato TERMINATED pela 0116 que ainda NÃO tem recibo
 * CSE_DISP_{careerId}_{contrato}_{ano}:
 *   1) paga a multa rescisória (buyout_clause ou 50% do salário anual) do
 *      caixa da equipe GERENCIADA da carreira, contando no teto — recibo
 *      financeiro com chave determinística CSE_TERM_{contrato};
 *   2) grava recibo CONTRACT_SLOT_EXCLUSIVE_DISPLACEMENT por ano em conflito;
 *   3) atualiza driver_career_records do piloto deslocado (FREE_AGENT);
 *   4) sincroniza teams_config_frozen e contracts_ledger da equipe gerenciada
 *      com o dono atual da vaga (start_season mais recente — mesma convenção
 *      da 0116).
 *
 * Caso concreto: Audi (team_0006), cockpit 2, 2028 — Rafael Câmara (pil_0013)
 * demitido com multa, Kimi Antonelli (pil_0003) assume o carro #2.
 *
 * SEGURANÇA: não apaga registros; não toca em standings, eventos ou no Radar;
 * idempotência por career_receipts (reexecutar não recobra multa nem duplica
 * recibo); contratos de equipes não gerenciadas não têm caixa a debitar
 * (mercado de IA), mas recebem recibo e atualização de dcr/grade.
 */

migrate(
  (app) => {
    let carreiras = []
    try {
      carreiras = app.findRecordsByFilter('careers', '1 = 1', '', 500, 0)
    } catch (err) {
      console.log('[0117] não consegui listar carreiras: ' + err)
      return
    }

    let multasPagas = 0
    let recibosGravados = 0
    let gradesSincronizadas = 0

    const temRecibo = function (chave) {
      try {
        const encontrados = app.findRecordsByFilter(
          'career_receipts',
          'idempotency_key = "' + chave + '"',
          '',
          1,
          0,
        )
        return encontrados.length > 0
      } catch (err) {
        return false
      }
    }

    for (const car of carreiras) {
      const careerId = car.id
      const managedTeamId = String(car.getString('managed_team_id') || '')
      const currentYear = car.getInt('current_year') || 2026

      let contratos = []
      try {
        contratos = app.findRecordsByFilter(
          'driver_contracts',
          'career_id = "' + careerId + '"',
          '',
          2000,
          0,
        )
      } catch (err) {
        console.log('[0117] carreira ' + careerId + ': falha ao ler contratos: ' + err)
        continue
      }

      const vivos = []
      for (const c of contratos) {
        const st = String(c.getString('contract_status') || '').toUpperCase()
        if (st === 'ACTIVE' || st === 'FUTURE') vivos.push(c)
      }

      // Deslocados: TERMINATED pela 0116, sem recibo ainda.
      for (const antigo of contratos) {
        const st = String(antigo.getString('contract_status') || '').toUpperCase()
        if (st !== 'TERMINATED') continue
        const motivo = String(antigo.getString('termination_reason') || '')
        if (motivo.indexOf('CONTRACT-SLOT-EXCLUSIVE-01') < 0) continue

        const role = String(antigo.getString('role') || '').toUpperCase()
        if (role !== 'PRIMARY_1' && role !== 'PRIMARY_2') continue
        const teamId = antigo.getString('team_id')
        const ini = antigo.getInt('start_season')
        const fim = antigo.getInt('end_season') || ini

        // Dono da vaga: contrato vivo da mesma equipe/cargo, piloto diferente,
        // com sobreposição de temporadas — o de start_season mais recente.
        let dono = null
        for (const c of vivos) {
          if (c.getString('team_id') !== teamId) continue
          if (String(c.getString('role') || '').toUpperCase() !== role) continue
          if (c.getString('driver_id') === antigo.getString('driver_id')) continue
          const ci = c.getInt('start_season')
          const cf = c.getInt('end_season') || ci
          if (Math.max(ini, ci) > Math.min(fim, cf)) continue
          if (!dono || ci > dono.getInt('start_season')) dono = c
        }
        if (!dono) continue

        // Anos em conflito sem recibo.
        const anosPendentes = []
        for (
          let ano = Math.max(ini, dono.getInt('start_season'));
          ano <= Math.min(fim, dono.getInt('end_season') || dono.getInt('start_season'));
          ano++
        ) {
          if (!temRecibo('CSE_DISP_' + careerId + '_' + antigo.id + '_' + ano)) {
            anosPendentes.push(ano)
          }
        }
        if (anosPendentes.length === 0) continue

        // 1) Multa rescisória — só debita do caixa da equipe gerenciada.
        const buyout =
          antigo.getInt('buyout_clause') || Math.round((antigo.getInt('salary_annual') || 0) * 0.5)
        const chaveMulta = 'CSE_TERM_' + antigo.id
        let multaPaga = false
        if (teamId === managedTeamId && buyout > 0 && !temRecibo(chaveMulta)) {
          let states = []
          try {
            states = app.findRecordsByFilter(
              'career_state',
              'career_id = "' + careerId + '"',
              '',
              1,
              0,
            )
          } catch (err) {
            states = []
          }
          if (states.length > 0) {
            const stt = states[0]
            const caixa = stt.getInt('cash_balance') || 0
            const tetoGasto = stt.getInt('cost_cap_spent') || 0
            const novoCaixa = caixa - buyout
            const novoTeto = tetoGasto + buyout
            stt.set('cash_balance', novoCaixa)
            stt.set('cost_cap_spent', novoTeto)
            app.save(stt)
            multaPaga = true
            multasPagas++

            try {
              const rcCol = app.findCollectionByNameOrId('career_receipts')
              const rcMulta = new Record(rcCol)
              rcMulta.set('career_id', careerId)
              rcMulta.set('user_id', car.getString('user_id') || '')
              rcMulta.set('action_type', 'DRIVER_TERMINATION_PENALTY_PAID')
              rcMulta.set('idempotency_key', chaveMulta)
              rcMulta.set('status', 'EXECUTED')
              rcMulta.set('payload', {
                contractId: antigo.id,
                oldDriverId: antigo.getString('driver_id'),
                ownerDriverId: dono.getString('driver_id'),
                teamId: teamId,
                cost: buyout,
                previousCash: caixa,
                newCash: novoCaixa,
                previousCapSpent: tetoGasto,
                newCapSpent: novoTeto,
                countsAgainstCostCap: true,
                trigger: 'MIGRATION_0117',
                executedAt: new Date().toISOString(),
              })
              app.save(rcMulta)
              recibosGravados++
            } catch (err) {
              console.log('[0117] falha ao gravar recibo de multa ' + chaveMulta + ': ' + err)
            }
          }
        }

        // 2) Recibo canônico por ano em conflito.
        for (const ano of anosPendentes) {
          try {
            const rcCol = app.findCollectionByNameOrId('career_receipts')
            const rc = new Record(rcCol)
            rc.set('career_id', careerId)
            rc.set('user_id', car.getString('user_id') || '')
            rc.set('action_type', 'CONTRACT_SLOT_EXCLUSIVE_DISPLACEMENT')
            rc.set('idempotency_key', 'CSE_DISP_' + careerId + '_' + antigo.id + '_' + ano)
            rc.set('status', 'EXECUTED')
            rc.set('payload', {
              trigger: 'MIGRATION_0117',
              oldContractId: antigo.id,
              oldDriverId: antigo.getString('driver_id'),
              ownerContractId: dono.id,
              ownerDriverId: dono.getString('driver_id'),
              teamId: teamId,
              role: role,
              seasonYear: ano,
              penaltyUsd: multaPaga ? buyout : 0,
              penaltyIdempotencyKey: chaveMulta,
            })
            app.save(rc)
            recibosGravados++
          } catch (err) {
            console.log(
              '[0117] falha ao gravar recibo CSE_DISP ' + antigo.id + ' ' + ano + ': ' + err,
            )
          }
        }

        // 3) driver_career_records do piloto deslocado → FREE_AGENT.
        try {
          const dcrs = app.findRecordsByFilter(
            'driver_career_records',
            'career_id = "' + careerId + '" && driver_id = "' + antigo.getString('driver_id') + '"',
            '',
            1,
            0,
          )
          if (dcrs.length > 0) {
            const dcr = dcrs[0]
            if (String(dcr.getString('active_contract_id') || '') === antigo.id) {
              dcr.set('current_team_id', '')
              dcr.set('current_role', '')
              dcr.set('active_contract_id', '')
              dcr.set('market_status', 'FREE_AGENT')
              let hist = []
              try {
                hist = JSON.parse(dcr.getString('career_history') || '[]') || []
              } catch (_) {
                hist = []
              }
              hist.push({
                action: 'RELEASED_TEAM',
                teamId: teamId,
                role: role,
                reason: 'CONTRACT_SLOT_EXCLUSIVE_DISPLACEMENT',
                timestamp: new Date().toISOString(),
              })
              dcr.set('career_history', hist)
              app.save(dcr)
            }
          }
        } catch (err) {
          console.log(
            '[0117] falha ao atualizar dcr de ' + antigo.getString('driver_id') + ': ' + err,
          )
        }

        // 4) Grade da equipe gerenciada: teams_config_frozen + contracts_ledger.
        if (teamId !== managedTeamId) continue
        const slotFrozen = role === 'PRIMARY_2' ? 'driver2Id' : 'driver1Id'
        const slotLedger = role === 'PRIMARY_2' ? 'driver2' : 'driver1'
        const donoDriverId = dono.getString('driver_id')

        let frozen = []
        try {
          frozen = JSON.parse(car.getString('teams_config_frozen') || '[]') || []
        } catch (_) {
          frozen = []
        }
        if (Array.isArray(frozen) && frozen.length > 0) {
          let mudouFrozen = false
          const novosFrozen = frozen.map(function (cfg) {
            if (!cfg || String(cfg.teamId || '') !== teamId) return cfg
            const atual = String(cfg[slotFrozen] || '')
            if (atual === donoDriverId) return cfg
            // Só assume a vaga se o titular atual do frozen ficou sem contrato vivo.
            const titularVivo = vivos.some(function (c) {
              if (c.getString('team_id') !== teamId) return false
              if (String(c.getString('role') || '').toUpperCase() !== role) return false
              if (c.getString('driver_id') !== atual) return false
              const ci = c.getInt('start_season')
              const cf = c.getInt('end_season') || ci
              return ci <= currentYear && cf >= currentYear
            })
            if (titularVivo) return cfg
            const proximo = JSON.parse(JSON.stringify(cfg))
            proximo[slotFrozen] = donoDriverId
            mudouFrozen = true
            return proximo
          })
          if (mudouFrozen) {
            car.set('teams_config_frozen', novosFrozen)
            app.save(car)
            gradesSincronizadas++
            console.log(
              '[0117] carreira ' +
                careerId +
                ': ' +
                slotFrozen +
                ' de ' +
                teamId +
                ' -> ' +
                donoDriverId +
                ' (dono da vaga ' +
                role +
                ' em ' +
                anosPendentes[0] +
                ').',
            )
          }
        }

        // contracts_ledger (career_state) — dono vigente na temporada atual.
        if (String(dono.getString('contract_status') || '').toUpperCase() === 'ACTIVE') {
          const di = dono.getInt('start_season')
          const df = dono.getInt('end_season') || di
          if (di <= currentYear && df >= currentYear) {
            try {
              const states = app.findRecordsByFilter(
                'career_state',
                'career_id = "' + careerId + '"',
                '',
                1,
                0,
              )
              if (states.length > 0) {
                const stt = states[0]
                let ledger = {}
                try {
                  ledger = JSON.parse(stt.getString('contracts_ledger') || '{}') || {}
                } catch (_) {
                  ledger = {}
                }
                const atual = ledger[slotLedger]
                if (!atual || String(atual.driverId || '') !== donoDriverId) {
                  ledger[slotLedger] = {
                    driverId: donoDriverId,
                    salaryAnnual: dono.getInt('salary_annual') || 0,
                    durationYears:
                      (dono.getInt('end_season') || dono.getInt('start_season')) -
                      dono.getInt('start_season') +
                      1,
                  }
                  stt.set('contracts_ledger', ledger)
                  app.save(stt)
                }
              }
            } catch (err) {
              console.log('[0117] falha ao sincronizar contracts_ledger: ' + err)
            }
          }
        }
      }
    }

    console.log(
      '[0117] CONTRACT-SLOT-EXCLUSIVE-02: ' +
        multasPagas +
        ' multa(s) paga(s), ' +
        recibosGravados +
        ' recibo(s) gravado(s), ' +
        gradesSincronizadas +
        ' grade(s) sincronizada(s).',
    )
  },
  (app) => {
    // Down no-op: estornar multas/recebidos reintroduziria a coexistência de
    // contratos na mesma vaga. Reexecutar a up é seguro (idempotente).
    console.log('[0117 down] no-op: recibos e multas de vaga exclusiva não são estornados.')
  },
)
