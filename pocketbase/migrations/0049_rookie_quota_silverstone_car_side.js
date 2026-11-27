// pocketbase/migrations/0049_rookie_quota_silverstone_car_side.js
// APEX GP MANAGER 2.0 — ROOKIE-QUOTA-CAR-SIDE-01
// Correção mínima, pontual e idempotente do recibo 7zbxnn204ls90xb:
// Adiciona carIndex: 2 no payload do recebido de km de Silverstone (Round 12, Emma Felbermayr pil_0026),
// preservando rigorosamente todo o conteúdo original do payload.

migrate(
  (app) => {
    try {
      const receipt = app.findRecordById('career_receipts', '7zbxnn204ls90xb')
      if (!receipt) {
        return
      }

      let payload = {}
      try {
        payload = JSON.parse(receipt.getString('payload') || '{}') || {}
      } catch (_) {
        payload = {}
      }

      // Idempotente: só altera se carIndex não for 2
      if (payload.carIndex !== 2) {
        payload.carIndex = 2
        receipt.set('payload', payload)
        app.save(receipt)
        console.log(
          '[0049_rookie_quota_silverstone_car_side] Recibo 7zbxnn204ls90xb atualizado com carIndex: 2.',
        )
      }
    } catch (err) {
      // Em base limpa (novas instâncias ou testes sem o record), não quebra a migração
      console.log(
        '[0049_rookie_quota_silverstone_car_side] Registro 7zbxnn204ls90xb não encontrado nesta base (no-op).',
      )
    }
  },
  (app) => {
    try {
      const receipt = app.findRecordById('career_receipts', '7zbxnn204ls90xb')
      if (!receipt) {
        return
      }

      let payload = {}
      try {
        payload = JSON.parse(receipt.getString('payload') || '{}') || {}
      } catch (_) {
        payload = {}
      }

      if ('carIndex' in payload) {
        delete payload.carIndex
        receipt.set('payload', payload)
        app.save(receipt)
      }
    } catch (_) {}
  },
)
