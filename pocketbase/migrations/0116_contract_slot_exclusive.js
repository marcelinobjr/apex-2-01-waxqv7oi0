/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0116: CONTRACT-SLOT-EXCLUSIVE-01 — uma vaga, um dono.
 *
 * DECISÃO DO DONO (19/11/2026):
 *   "encerre o contrato de camara e nao permita que isso ocorra novamente.
 *    se contratar um novo piloto o anterior é demitido"
 *
 * O QUE ESTA MIGRAÇÃO FAZ
 * -----------------------
 * 1) CASO CONCRETO — Audi (`team_0006`), cockpit 2, temporada 2028:
 *    Rafael Câmara (`pil_0013`, contrato 2027–2028) é encerrado, porque o cockpit 2
 *    foi contratado com Kimi Antonelli (`pil_0003`, 2028–2029).
 *    Sem isso, a virada de temporada escalfa o Câmara (contrato mais antigo) e manda
 *    o Antonelli — o contratado — para reserva.
 *
 * 2) REGRA GERAL — qualquer vaga (equipe + cargo) com MAIS DE UM contrato vivo na
 *    mesma temporada é normalizada: fica o de `start_season` MAIS RECENTE (o dono
 *    atual da vaga) e os anteriores são encerrados com motivo registrado.
 *
 * POR QUE "MAIS RECENTE" E NÃO "MAIS ANTIGO"
 * ------------------------------------------
 * A convenção anterior (o planejador pegava o primeiro que encontrava) fazia o piloto
 * ANTIGO prevalecer — e foi exatamente o defeito: contratar não mudava nada. A regra
 * do produto é a oposta: quem chega por último assume a vaga.
 *
 * ESCOPO E SEGURANÇA
 * ------------------
 * - Não apaga nenhum registro: só muda `contract_status`, `terminated_at` e
 *   `termination_reason` (auditável).
 * - Não toca em contratos EXPIRED/TERMINATED nem em contratos que não valem no ano.
 * - Idempotente: reexecutar não muda nada, porque só age onde há mais de um vivo.
 * - Somente carreiras existentes; contrato cuja temporada não está entre start/end
 *   não entra.
 */

migrate(
  (app) => {
    const STATUS_VIVOS = ['ACTIVE', 'FUTURE']

    let carreiras = []
    try {
      carreiras = app.findRecordsByFilter('careers', '1 = 1', '', 100, 0)
    } catch (err) {
      console.log('[0116] não consegui listar carreiras: ' + err)
      return
    }

    let encerrados = 0
    let vagasNormalizadas = 0

    for (const car of carreiras) {
      let contratos = []
      try {
        contratos = app.findRecordsByFilter(
          'driver_contracts',
          'career_id = "' + car.id + '"',
          '',
          2000,
          0,
        )
      } catch (err) {
        console.log('[0116] carreira ' + car.id + ': falha ao ler contratos: ' + err)
        continue
      }

      // Agrupa por (ano, equipe, cargo) — cada grupo é uma disputa de vaga.
      const grupos = {}

      for (const c of contratos) {
        const st = String(c.getString('contract_status') || '').toUpperCase()
        if (STATUS_VIVOS.indexOf(st) < 0) continue

        const ini = c.getInt('start_season')
        const fim = c.getInt('end_season') || ini
        if (ini <= 0 || fim < ini) continue

        const teamId = c.getString('team_id')
        const role = String(c.getString('role') || '').toUpperCase()
        if (role !== 'PRIMARY_1' && role !== 'PRIMARY_2' && role !== 'RESERVE') continue

        // Um grupo por temporada coberta pelo contrato.
        for (let ano = ini; ano <= fim; ano++) {
          const chave = ano + '|' + teamId + '|' + role
          if (!grupos[chave]) grupos[chave] = []
          const jaTem = grupos[chave].some((x) => x.id === c.id)
          if (!jaTem) grupos[chave].push(c)
        }
      }

      for (const chave of Object.keys(grupos)) {
        const lista = grupos[chave]
        if (lista.length < 2) continue

        const partes = chave.split('|')
        const ano = Number(partes[0])
        const teamId = partes[1]
        const role = partes[2]

        // Dono atual = start_season mais recente (empate: created mais recente).
        const ordenado = [...lista].sort((a, b) => {
          const sa = a.getInt('start_season')
          const sb = b.getInt('start_season')
          if (sa !== sb) return sb - sa
          return String(b.get('created') || '').localeCompare(String(a.get('created') || ''))
        })
        const dono = ordenado[0]

        vagasNormalizadas++

        for (let i = 1; i < ordenado.length; i++) {
          const antigo = ordenado[i]
          const antigoDriver = antigo.getString('driver_id')
          try {
            antigo.set('contract_status', 'TERMINATED')
            antigo.set('terminated_at', new Date().toISOString())
            antigo.set(
              'termination_reason',
              'CONTRACT-SLOT-EXCLUSIVE-01: vaga ' +
                role +
                ' da equipe ' +
                teamId +
                ' em ' +
                ano +
                ' assumida por ' +
                dono.getString('driver_id') +
                ' (contratado depois).',
            )
            app.save(antigo)
            encerrados++
            console.log(
              '[0116] encerrado ' +
                antigoDriver +
                ' (' +
                role +
                ' ' +
                teamId +
                ' ' +
                ano +
                ') — vaga é de ' +
                dono.getString('driver_id'),
            )
          } catch (err) {
            console.log('[0116] falha ao encerrar contrato ' + antigo.id + ': ' + err)
          }
        }
      }
    }

    console.log(
      '[0116] CONTRACT-SLOT-EXCLUSIVE-01: ' +
        vagasNormalizadas +
        ' vaga(s) com mais de um dono; ' +
        encerrados +
        ' contrato(s) encerrado(s).',
    )
  },
  (app) => {
    // Down no-op: repor contratos duplicados reintroduziria o defeito.
    console.log('[0116 down] no-op: não reativamos contratos encerrados por vaga duplicada.')
  },
)
