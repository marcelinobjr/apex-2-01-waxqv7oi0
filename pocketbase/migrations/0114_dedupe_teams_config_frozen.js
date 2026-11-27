/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0114: SEASON-REPLACE-SELF-01 — remove equipe duplicada de `teams_config_frozen`.
 *
 * O DEFEITO
 * ---------
 * O encerramento 2027→2028 abortou com:
 *   [DUPLICATE_DRIVER_ACROSS_TEAMS] Piloto gen_86d890_2026_0001 escalado como titular
 *   em múltiplas equipes (team_0017 e team_0017)
 *
 * As duas equipes citadas são A MESMA (`team_0017`). Isso acontece quando a lista
 * `teams_config_frozen` da carreira contém a mesma equipe duas vezes: o planejador
 * de roster cria duas entradas com o mesmo `teamId`, cada uma puxa o mesmo contrato
 * de titular, e a validação acusa o piloto como titular "em múltiplas equipes".
 *
 * POR QUE AQUI E NÃO SÓ NO CÓDIGO
 * -------------------------------
 * A correção no planejador (v0.0.751) evita duplicar ao MONTAR o grid. Mas a origem
 * é o dado gravado na carreira, lido por outros pontos — inclusive
 * `buildCompetitorsList`, que monta a lista de carros da corrida. Equipe duplicada
 * ali gera carros a mais no grid.
 *
 * O QUE ESTA MIGRAÇÃO FAZ
 * -----------------------
 * Percorre `careers.teams_config_frozen` e mantém APENAS a primeira ocorrência de cada
 * `teamId`, na ordem original. Nada mais do objeto é alterado.
 *
 * ESCOPO: somente o campo JSON `teams_config_frozen` das carreiras. Não toca em
 * contratos, resultados, standings nem eventos.
 */

migrate(
  (app) => {
    let carreiras = []
    try {
      carreiras = app.findRecordsByFilter('careers', '1 = 1', '', 200, 0)
    } catch (err) {
      console.log('[0114] não consegui listar carreiras: ' + err)
      return
    }

    for (const car of carreiras) {
      let frozen = []
      try {
        // getString + JSON.parse: `record.get()` em campo JSON devolve tipos
        // inconsistentes nesta instância (bytes ou tipo Go que mente no Array.isArray).
        frozen = JSON.parse(car.getString('teams_config_frozen') || '[]')
      } catch (err) {
        console.log('[0114] carreira ' + car.id + ': frozen ilegível, seguindo.')
        continue
      }
      if (!Array.isArray(frozen) || frozen.length === 0) continue

      const vistos = {}
      const unicos = []
      let removidos = 0
      for (const t of frozen) {
        const id = String(t && t.teamId ? t.teamId : '')
        if (!id) {
          unicos.push(t)
          continue
        }
        if (vistos[id]) {
          removidos++
          continue
        }
        vistos[id] = true
        unicos.push(t)
      }

      if (removidos === 0) {
        console.log('[0114] carreira ' + car.id + ': sem equipe duplicada.')
        continue
      }

      car.set('teams_config_frozen', unicos)
      app.save(car)
      console.log(
        '[0114] carreira ' +
          car.id +
          ': teams_config_frozen ' +
          frozen.length +
          ' -> ' +
          unicos.length +
          ' (' +
          removidos +
          ' duplicada(s) removida(s)).',
      )
    }
  },
  (app) => {
    // Down no-op: repor a duplicata reintroduziria o defeito que trava a temporada.
    console.log('[0114 down] no-op: não repomos equipe duplicada.')
  },
)
