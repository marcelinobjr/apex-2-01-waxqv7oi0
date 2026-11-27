// pocketbase/migrations/0051_rookie_quota_monaco_car_side.js
// APEX GP MANAGER 2.0 — RQC-MONACO-REPAIR
// Correção mínima, pontual e idempotente do recibo de km da Emma Felbermayr (pil_0026)
// no TL1 de Mônaco (Round 8, temporada 2026, 120.1 km, Carro 1):
// Adiciona carIndex: 1 no payload do recibo correspondente, criando-o se não existir,
// seguindo a convenção de chave de idempotência de weekendStateService:
// DRIVER_LICENCE_KM_{careerId}_{eventId}_{sessionCode}_{driverId}
// Preserva rigorosamente idempotência e segurança em bancos vazios.

migrate(
  (app) => {
    try {
      const careerId = 'dz6x70tw5ce3vbr'
      const eventId = 'kyxelfle50ycv7k'
      const driverId = 'pil_0026'
      const sessionCode = 'TL1'
      const targetKey = `DRIVER_LICENCE_KM_${careerId}_${eventId}_${sessionCode}_${driverId}`

      // 1. Procurar recibos existentes com esta chave ou que representem o TL1 de Mônaco para a Emma
      let existingReceipt = null
      try {
        existingReceipt = app.findFirstRecordByFilter(
          'career_receipts',
          `idempotency_key = '${targetKey}'`,
        )
      } catch (_) {
        existingReceipt = null
      }

      if (!existingReceipt) {
        // Tenta buscar por career_id + action_type + eventId / driverId
        try {
          const receipts = app.findRecordsByFilter(
            'career_receipts',
            `career_id = '${careerId}' && action_type = 'DRIVER_LICENCE_KM_RECORDED'`,
            '-created',
            50,
            0,
          )
          for (let i = 0; i < receipts.length; i++) {
            const r = receipts[i]
            let p = {}
            try {
              p = JSON.parse(r.getString('payload') || '{}') || {}
            } catch (_) {
              p = {}
            }
            if (
              (p.eventId === eventId ||
                (r.getString('idempotency_key') || '').indexOf(eventId) !== -1) &&
              (p.driverId === driverId ||
                (r.getString('idempotency_key') || '').indexOf(driverId) !== -1)
            ) {
              existingReceipt = r
              break
            }
          }
        } catch (_) {}
      }

      if (existingReceipt) {
        let payload = {}
        try {
          payload = JSON.parse(existingReceipt.getString('payload') || '{}') || {}
        } catch (_) {
          payload = {}
        }

        let modified = false
        if (payload.carIndex !== 1) {
          payload.carIndex = 1
          modified = true
        }
        if (payload.completedKm !== 120.1) {
          payload.completedKm = 120.1
          modified = true
        }
        if (payload.driverId !== driverId) {
          payload.driverId = driverId
          modified = true
        }
        if (payload.eventId !== eventId) {
          payload.eventId = eventId
          modified = true
        }
        if (payload.sessionCode !== sessionCode) {
          payload.sessionCode = sessionCode
          modified = true
        }

        if (modified) {
          existingReceipt.set('payload', payload)
          app.save(existingReceipt)
          console.log(
            `[0051_rookie_quota_monaco_car_side] Recibo ${existingReceipt.id} atualizado com carIndex: 1.`,
          )
        } else {
          console.log(
            `[0051_rookie_quota_monaco_car_side] Recibo ${existingReceipt.id} já possui carIndex: 1 (no-op).`,
          )
        }
      } else {
        // Se a carreira e o evento existirem neste banco, cria o recibo oficial
        let career = null
        try {
          career = app.findRecordById('careers', careerId)
        } catch (_) {
          career = null
        }

        if (!career) {
          console.log(
            '[0051_rookie_quota_monaco_car_side] Carreira dz6x70tw5ce3vbr não encontrada nesta base (no-op em banco vazio/novo).',
          )
          return
        }

        const userId = career.getString('user_id')
        const collection = app.findCollectionByNameOrId('career_receipts')
        const newRecord = new Record(collection)

        newRecord.set('career_id', careerId)
        newRecord.set('user_id', userId)
        newRecord.set('action_type', 'DRIVER_LICENCE_KM_RECORDED')
        newRecord.set('idempotency_key', targetKey)
        newRecord.set('status', 'EXECUTED')
        newRecord.set('payload', {
          carIndex: 1,
          completedKm: 120.1,
          driverId: driverId,
          eventId: eventId,
          sessionCode: sessionCode,
        })

        app.save(newRecord)
        console.log(
          `[0051_rookie_quota_monaco_car_side] Recibo criado com sucesso (${targetKey}) com carIndex: 1.`,
        )
      }
    } catch (err) {
      console.log(
        '[0051_rookie_quota_monaco_car_side] Erro ao executar migração de reparo de Mônaco:',
        err,
      )
    }
  },
  (app) => {
    try {
      const careerId = 'dz6x70tw5ce3vbr'
      const eventId = 'kyxelfle50ycv7k'
      const driverId = 'pil_0026'
      const sessionCode = 'TL1'
      const targetKey = `DRIVER_LICENCE_KM_${careerId}_${eventId}_${sessionCode}_${driverId}`

      try {
        const receipt = app.findFirstRecordByFilter(
          'career_receipts',
          `idempotency_key = '${targetKey}'`,
        )
        if (receipt) {
          app.delete(receipt)
        }
      } catch (_) {}
    } catch (_) {}
  },
)
