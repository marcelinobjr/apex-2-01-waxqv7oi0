// pocketbase/hooks/rd_facility_probe2.js
// SONDA 27/12/2026 — diagnóstico de leitura de facilities_state. Remover depois.
//
// Pergunta que esta rota responde: o hook está executando o código NOVO? E o
// campo `facilities_state` de `career_state` chega como objeto ou como string?
// Sem essa resposta eu não sei se o problema é build velho ou tipo de dado.
routerAdd('GET', '/backend/v1/rd/facility-probe2', (c) => {
  const careerId = String(c.request.url.query().get('career_id') || 'j55rjzknyonyep6')
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  const out = { careerId: careerId, passos: [] }
  try {
    const sts = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
      c: careerId,
    })
    out.estadoEncontrado = sts.length
    if (sts.length > 0) {
      const rec = sts[0]
      const bruto = rec.get('facilities_state')
      out.tipoDoGet = typeof bruto
      out.ehArray = Array.isArray(bruto)
      try {
        out.tamanhoJson = JSON.stringify(bruto).length
        out.comeco = JSON.stringify(bruto).slice(0, 120)
      } catch (e) {
        out.stringifyErro = String(e)
      }

      // tentativa A: tratar como objeto
      let somaA = 0
      let qtdA = 0
      try {
        let mapa = bruto
        if (typeof bruto === 'string') mapa = JSON.parse(bruto)
        for (const k in mapa) {
          const v = Number(mapa[k])
          if (Number.isFinite(v) && v > 0) {
            somaA += Math.min(5, Math.max(1, v))
            qtdA++
          }
        }
      } catch (e) {
        out.erroA = String(e)
      }
      out.A = { soma: somaA, qtd: qtdA, media: qtdA > 0 ? somaA / qtdA : null }

      // tentativa B: getString
      let somaB = 0
      let qtdB = 0
      try {
        const s = rec.getString('facilities_state')
        out.getStringPresente = s.length
        const mapa = JSON.parse(s || '{}')
        for (const k in mapa) {
          const v = Number(mapa[k])
          if (Number.isFinite(v) && v > 0) {
            somaB += Math.min(5, Math.max(1, v))
            qtdB++
          }
        }
      } catch (e) {
        out.erroB = String(e)
      }
      out.B = { soma: somaB, qtd: qtdB, media: qtdB > 0 ? somaB / qtdB : null }

      // tentativa C: coleção facilities_state ainda existe?
      try {
        const facs = $app.findRecordsByFilter('facilities_state', 'career_id = {:c}', '', 100, 0, {
          c: careerId,
        })
        out.colecaoEncontrada = facs.length
      } catch (e) {
        out.colecaoErro = String(e)
      }
    }
  } catch (e) {
    out.erro = String(e)
  }
  return c.json(200, out)
})
