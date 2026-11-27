/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0115: DIAG-AUDI-LINEUP — relatório de escalação para diagnóstico.
 *
 * POR QUE EXISTE
 * --------------
 * O dono perguntou "quais são os pilotos inscritos da Audi?" e a sessão de leitura
 * da API expirou. Em vez de responder de memória (que já mudou várias vezes nesta
 * semana), esta migração LÊ o banco no servidor e escreve o resultado no log,
 * de forma legível. É somente leitura: não altera nenhum registro.
 *
 * Também lista pilotos com id procedural (`gen_...`), que é o que aparece cru na
 * tela de classificação — sinal de que o nome de exibição não está sendo resolvido.
 */

migrate(
  (app) => {
    try {
      const carreiras = app.findRecordsByFilter('careers', '1 = 1', '', 50, 0)
      for (const car of carreiras) {
        const careerId = car.id

        let contratos = []
        try {
          contratos = app.findRecordsByFilter(
            'driver_contracts',
            'career_id = "' + careerId + '"',
            '',
            1000,
            0,
          )
        } catch (err) {
          console.log('[0115] falha ao ler contratos da carreira ' + careerId + ': ' + err)
          continue
        }

        const anoAtual = Number(car.getInt('current_year')) || 2027

        const nomeDe = (id) => {
          try {
            const d = app.findFirstRecordByFilter('drivers', 'driver_id = "' + id + '"')
            return d.getString('name') || d.getString('nome') || id
          } catch (_) {
            return id
          }
        }

        const valeEm = (c, ano) => {
          const st = String(c.getString('contract_status') || '').toUpperCase()
          if (st !== 'ACTIVE' && st !== 'FUTURE') return false
          const ini = c.getInt('start_season')
          const fim = c.getInt('end_season') || ini
          return ini <= ano && ano <= fim
        }

        for (const ano of [anoAtual, anoAtual + 1]) {
          const porEquipe = {}
          for (const c of contratos) {
            if (!valeEm(c, ano)) continue
            const tid = c.getString('team_id')
            if (!porEquipe[tid]) porEquipe[tid] = []
            porEquipe[tid].push({
              role: c.getString('role'),
              driver: c.getString('driver_id'),
              nome: nomeDe(c.getString('driver_id')),
              status: c.getString('contract_status'),
            })
          }
          // Só a Audi (team_0006) em detalhe; as demais, contagem.
          console.log(
            '[0115-AUDI] carreira ' +
              careerId +
              ' ano ' +
              ano +
              ' TEAM_0006 = ' +
              JSON.stringify(porEquipe['team_0006'] || []),
          )
          const resumo = Object.keys(porEquipe)
            .sort()
            .map((t) => t + ':' + porEquipe[t].length)
            .join(' ')
          console.log('[0115-RESUMO] carreira ' + careerId + ' ano ' + ano + ' -> ' + resumo)
        }

        // Pilotos com id procedural aparecendo em contratos válidos
        const procedurais = contratos
          .filter((c) => valeEm(c, anoAtual) || valeEm(c, anoAtual + 1))
          .filter((c) => String(c.getString('driver_id')).indexOf('gen_') === 0)
          .map((c) => c.getString('driver_id') + '@' + c.getString('team_id'))
        console.log('[0115-PROCEDURAIS] ' + careerId + ' = ' + JSON.stringify(procedurais))
      }
    } catch (err) {
      console.log('[0115] erro geral: ' + err)
    }
  },
  (app) => {
    console.log('[0115 down] no-op: migração apenas de diagnóstico.')
  },
)
