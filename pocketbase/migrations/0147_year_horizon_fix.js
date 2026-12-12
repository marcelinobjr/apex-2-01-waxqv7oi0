// APEX 2.01 — 0147 — HORIZONTE DE ANO (correção da 0146).
//
// POR QUE ESTA MIGRAÇÃO EXISTE
// A 0146 foi escrita assumindo que `col.fields` é um array mutável e que
// alterar `f.max` seguido de `app.save(col)` persistiria. MEDIDO: a 0146
// aparece como `applied`, mas `careers.initial_year` e `current_year`
// continuaram com `max: 2050` e a transição para 2051 seguiu respondendo
//   GoError: current_year: Must be less or equal than 2050
// A causa é a forma da API: `col.fields` é uma LISTA DE CAMPOS TIPADA, cujo
// acesso é por `getByName(...)`, e a mutação precisa ser feita no objeto de
// campo retornado (ou o campo recriado). Iterar o array cru não altera o
// registro persistido.
//
// HORIZONTE: 1950..2100 (2026 + 50 = 2076 com margem de 24 anos).
// Nenhum dado é reescrito. Nenhum ano inicial muda.

migrate(
  (app) => {
    const HORIZONTE_MAX = 2100
    const HORIZONTE_MIN = 1950

    const alvos = {
      careers: ['initial_year', 'current_year'],
      seasons: ['year'],
    }

    const ajustados = []
    const naoEncontrados = []

    const nomesCol = Object.keys(alvos)
    for (let i = 0; i < nomesCol.length; i++) {
      const nomeCol = nomesCol[i]
      let col = null
      try {
        col = app.findCollectionByNameOrId(nomeCol)
      } catch (_) {
        naoEncontrados.push(nomeCol)
        continue
      }

      const camposAlvo = alvos[nomeCol]
      let mudou = false
      for (let k = 0; k < camposAlvo.length; k++) {
        const nomeCampo = camposAlvo[k]
        let f = null
        try {
          f = col.fields.getByName(nomeCampo)
        } catch (_) {
          f = null
        }
        if (!f) {
          naoEncontrados.push(nomeCol + '.' + nomeCampo)
          continue
        }
        const maxAntes = f.max === null || f.max === undefined ? null : Number(f.max)
        const minAntes = f.min === null || f.min === undefined ? null : Number(f.min)
        if (
          maxAntes === null ||
          maxAntes < HORIZONTE_MAX ||
          (minAntes !== null && minAntes > HORIZONTE_MIN)
        ) {
          f.max = HORIZONTE_MAX
          f.min = HORIZONTE_MIN
          mudou = true
          ajustados.push(
            nomeCol + '.' + nomeCampo + ': ' + String(maxAntes) + ' → ' + HORIZONTE_MAX,
          )
        }
      }

      if (mudou) {
        app.save(col)
        console.log('0147: ' + nomeCol + ' salva com horizonte ' + HORIZONTE_MAX + '.')
      } else {
        console.log('0147: ' + nomeCol + ' já estava no horizonte.')
      }
    }

    console.log(
      '0147: ajustados=[' +
        ajustados.join(' | ') +
        '] naoEncontrados=[' +
        naoEncontrados.join(' | ') +
        ']',
    )
  },
  (app) => {
    // Reversão conservadora: devolve o teto 2050 só nos campos originais.
    // Reverter com carreiras acima de 2050 as tornaria inválidas — por isso a
    // reversão é documentada como insegura após uso real.
    const alvos = { careers: ['initial_year', 'current_year'], seasons: ['year'] }
    const nomesCol = Object.keys(alvos)
    for (let i = 0; i < nomesCol.length; i++) {
      try {
        const col = app.findCollectionByNameOrId(nomesCol[i])
        const camposAlvo = alvos[nomesCol[i]]
        for (let k = 0; k < camposAlvo.length; k++) {
          const f = col.fields.getByName(camposAlvo[k])
          if (f) {
            f.max = 2050
            f.min = 1950
          }
        }
        app.save(col)
      } catch (_) {}
    }
  },
)
