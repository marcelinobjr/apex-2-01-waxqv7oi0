// APEX 2.01 — 0146 — HORIZONTE DE ANO DA CARREIRA.
//
// DEFEITO CORRIGIDO (medido 11/12/2026): `careers.initial_year`,
// `careers.current_year` e `seasons.year` nasceram na migração 0002 com
// `max: 2050`. Uma carreira iniciada em 2026 — o início normal oferecido ao
// jogador — alcança 2050 e PARA: são 24 transições de ano, enquanto o §30
// pede 30 a 50. O teto não é regra de jogo, é um limite arbitrário do schema.
//
// HORIZONTE DEFINIDO: 1950..2100.
//   - exigência desta rodada: 2026 + 50 transições = 2076;
//   - margem de 24 anos acima disso, para que uma carreira longa não volte a
//     esbarrar no teto e para não precisar de nova migração a cada campanha;
//   - o piso de 1950 é mantido: nenhuma carreira histórica é invalidada.
//
// O QUE ESTA MIGRAÇÃO NÃO FAZ:
//   - não altera nenhum dado existente (nenhum registro é reescrito);
//   - não muda o ano inicial oferecido ao jogador;
//   - não recria carreiras nem apaga histórico;
//   - não mexe em regra econômica, esportiva ou de calendário.
//
// Campos tratados: todo campo NUMÉRICO de ano ("year"/"season") cujo `max`
// esteja abaixo do novo horizonte, nas coleções onde o ano é referência.
// A lista é explícita para não alterar coleção fora do escopo por acidente;
// `rd_annual_projects` e afins já nascem sem teto e ficam intocados.

migrate(
  (app) => {
    const HORIZONTE_MAX = 2100
    const HORIZONTE_MIN = 1950

    const colecoes = [
      'careers',
      'seasons',
      'season_events',
      'power_unit_specifications',
      'power_unit_supply_contracts',
      'power_unit_programs',
      'component_specifications',
    ]

    const ajustados = []

    for (let i = 0; i < colecoes.length; i++) {
      const nomeCol = colecoes[i]
      let col = null
      try {
        col = app.findCollectionByNameOrId(nomeCol)
      } catch (_) {
        console.log('0146: ' + nomeCol + ' ausente — ignorada.')
        continue
      }

      let mudou = false
      const campos = col.fields
      for (let k = 0; k < campos.length; k++) {
        const f = campos[k]
        const nomeCampo = String(f.name || '')
        const n = nomeCampo.toLowerCase()
        if (n.indexOf('year') < 0 && n.indexOf('season') < 0) continue
        if (String(f.type).toLowerCase().indexOf('number') < 0) continue

        let tocou = false
        const maxAtual = f.max === null || f.max === undefined ? null : Number(f.max)
        if (maxAtual !== null && maxAtual < HORIZONTE_MAX) {
          f.max = HORIZONTE_MAX
          tocou = true
        }
        const minAtual = f.min === null || f.min === undefined ? null : Number(f.min)
        if (minAtual !== null && minAtual > HORIZONTE_MIN) {
          f.min = HORIZONTE_MIN
          tocou = true
        }
        if (tocou) {
          ajustados.push(
            nomeCol + '.' + nomeCampo + ' → [' + HORIZONTE_MIN + ', ' + HORIZONTE_MAX + ']',
          )
          mudou = true
        }
      }

      if (mudou) {
        app.save(col)
        console.log('0146: ' + nomeCol + ' ampliada.')
      }
    }

    console.log(
      '0146: horizonte de ano = ' +
        HORIZONTE_MIN +
        '..' +
        HORIZONTE_MAX +
        '. Campos ajustados: ' +
        (ajustados.length > 0 ? ajustados.join(' | ') : 'nenhum (já estavam no horizonte)'),
    )
  },
  (app) => {
    // Reversão: devolve o teto original a 2050 somente onde ele existia antes.
    // (Documentado como reversão conservadora; carreiras acima de 2050
    // passariam a violar o schema e portanto NÃO devem ser revertidas na
    // prática sem antes trazê-las de volta ao intervalo.)
    const originais = {
      'careers.initial_year': 2050,
      'careers.current_year': 2050,
      'seasons.year': 2050,
    }
    const nomes = Object.keys(originais)
    for (let i = 0; i < nomes.length; i++) {
      const partes = nomes[i].split('.')
      try {
        const col = app.findCollectionByNameOrId(partes[0])
        const campos = col.fields
        for (let k = 0; k < campos.length; k++) {
          if (campos[k].name === partes[1]) campos[k].max = originais[nomes[i]]
        }
        app.save(col)
      } catch (_) {}
    }
  },
)
