// 0142 — APEX 2.01 — RD-UI: ajustes de obrigatoriedade do programa anual.
//
// DEFEITO CORRIGIDO (medido em execução real, 10/12/2026):
// a criação de um programa de CONTINUIDADE falhava com
//   authorized_investment: Cannot be blank
//   duration_gps: Cannot be blank
// porque as duas colunas eram `required: true` e a continuidade vale ZERO por
// definição (sem investimento estrutural e sem prazo de pesquisa).
//
// Zero é um VALOR LEGÍTIMO aqui, não ausência de dado. A coleção passa a
// aceitar 0 nesses dois campos; os demais controles continuam no servidor
// (a rota valida filosofia, prazo e investimento — o cliente não define nada).
//
// Nenhum dado existente é alterado. Nenhuma regra econômica muda.

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('rd_annual_projects')
    } catch (_) {
      console.log('0142: rd_annual_projects ausente — nada a ajustar.')
      return
    }

    let mudou = false
    const campos = col.fields
    for (let i = 0; i < campos.length; i++) {
      const f = campos[i]
      if (f.name === 'authorized_investment' || f.name === 'duration_gps') {
        if (f.required === true) {
          f.required = false
          mudou = true
        }
      }
      // consumed_investment / gps_processed / progress_pct também nascem em 0
      if (
        f.name === 'consumed_investment' ||
        f.name === 'gps_processed' ||
        f.name === 'progress_pct'
      ) {
        if (f.required === true) {
          f.required = false
          mudou = true
        }
      }
    }

    if (mudou) {
      app.save(col)
      console.log(
        '0142: authorized_investment/duration_gps/consumed_investment/gps_processed/progress_pct ' +
          'passaram a aceitar zero (necessário para CONTINUIDADE).',
      )
    } else {
      console.log('0142: campos já aceitavam zero — nenhuma alteração.')
    }
  },
  (app) => {
    // reversão conservadora: volta a exigir os dois campos obrigatórios
    try {
      const col = app.findCollectionByNameOrId('rd_annual_projects')
      const campos = col.fields
      for (let i = 0; i < campos.length; i++) {
        const f = campos[i]
        if (f.name === 'authorized_investment' || f.name === 'duration_gps') f.required = true
      }
      app.save(col)
    } catch (_) {}
  },
)
