// pocketbase/migrations/0050_rookie_quota_barcelona_car_side.js
// APEX GP MANAGER 2.0 — ROOKIE-QUOTA-CREDIT-04
// Correção mínima, pontual e idempotente do recibo 6hryqqx8dw3egii:
// Adiciona carIndex: 1 no payload do recibo de km de Barcelona (Round 9, Emma Felbermayr pil_0026),
// preservando rigorosamente todo o conteúdo original do payload e chave de idempotência.

migrate(
  (app) => {
    try {
      const receipt = app.findRecordById('career_receipts', '6hryqqx8dw3egii')
      if (!receipt) {
        return
      }

      let payload = {}
      try {
        payload = JSON.parse(receipt.getString('payload') || '{}') || {}
      } catch (_) {
        payload = {}
      }

      // Idempotente: só altera se carIndex não for 1
      if (payload.carIndex !== 1) {
        payload.carIndex = 1
        receipt.set('payload', payload)
        app.save(receipt)
        console.log(
          '[0050_rookie_quota_barcelona_car_side] Recibo 6hryqqx8dw3egii atualizado com carIndex: 1.',
        )
      }
    } catch (err) {
      // Em base limpa (novas instâncias ou testes sem o record), não quebra a migração
      console.log(
        '[0050_rookie_quota_barcelona_car_side] Registro 6hryqqx8dw3egii não encontrado nesta base (no-op).',
      )
    }
  },
  (app) => {
    try {
      const receipt = app.findRecordById('career_receipts', '6hryqqx8dw3egii')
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
