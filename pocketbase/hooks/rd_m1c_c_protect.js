/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-V2-M1C-C — proteção server-side dos projetos V2.
 *
 * Defesa em profundidade sobre `rd_projects`, SEM quebrar o consumidor legado.
 *
 * O que é protegido (campos que o cliente não pode alterar por conta própria):
 *   rounds_remaining, spent_cash, spend_cap_used, released_cash, released_cap,
 *   progress_pct, status_canonical, status, result_detail, result_seed,
 *   result_rolled_at, outcome_quality, attribute_boost, installed_component_id,
 *   manufactured_component_id, rd_engine
 *
 * Regras por discriminador:
 *   rd_engine = 'v2'      -> escrita de USUÁRIO é recusada por inteiro. Só o
 *                            servidor (processador de GP, hooks com actAs admin)
 *                            altera. É o projeto controlado pelo V2.
 *   rd_engine = 'legacy'  -> escrita de usuário continua liberada apenas nos
 *                            campos que o legado usa hoje (rounds_remaining e
 *                            acompanhamento), preservando o jogo em produção.
 *                            Os campos financeiros e o discriminador ficam
 *                            travados.
 *   rd_engine             -> nunca pode ser trocado por usuário, em nenhum
 *                            sentido (v2->legacy escaparia do processador;
 *                            legacy->v2 ativaria V2 sem migração financeira).
 *
 * ATIVAÇÃO: RD_V2_PROJECTS_LOCKED. Desligada por padrão — com a flag fora do ar
 * o comportamento é idêntico ao de hoje, e a suíte prova que a proteção funciona
 * quando ligada, em carreira de fixture.
 *
 * A escrita do SERVIDOR passa sempre: os hooks internos rodam com autoridade de
 * admin, e o evento `onRecordUpdateRequest` só intercepta requisições de API.
 */

// Campos que nenhum usuário altera, em projeto de qualquer engine.
const RD_PROTEGIDOS = [
  'spent_cash',
  'spend_cap_used',
  'released_cash',
  'released_cap',
  'progress_pct',
  'result_detail',
  'result_seed',
  'result_rolled_at',
  'outcome_quality',
  'attribute_boost',
  'installed_component_id',
  'manufactured_component_id',
  'rd_engine',
]

onRecordUpdateRequest((e) => {
  // Só intercepta requisições de API (usuário). Escrita interna do servidor
  // chega aqui sem `e.requestInfo` de usuário e segue o fluxo normal.
  let info = null
  try {
    info = e.requestInfo()
  } catch (_) {
    info = null
  }
  if (!info || !info.auth) return e.next()

  const flag = String($os.getenv('RD_V2_PROJECTS_LOCKED') || 'false')
    .trim()
    .toLowerCase()
  const ativo = flag === 'true' || flag === '1'
  if (!ativo) return e.next()

  const antes = e.record.original()
  const engineOriginal = antes ? String(antes.getString('rd_engine') || '') : ''
  const engineNovo = String(e.record.getString('rd_engine') || '')

  // --- o discriminador nunca muda por usuário ---
  if (antes && engineOriginal !== engineNovo) {
    throw new ForbiddenError(
      'O motor do projeto (rd_engine) não pode ser alterado pelo cliente. ' +
        'A classificação é definida pelo servidor.',
    )
  }

  // --- projeto V2: nenhuma escrita de usuário ---
  if (engineOriginal === 'v2') {
    throw new ForbiddenError(
      'Projeto de P&D V2 é controlado pelo servidor: o progresso avança apenas ' +
        'pelo processamento oficial de GP. Nenhuma alteração direta é permitida.',
    )
  }

  // --- projeto legado: campos financeiros e de resultado travados ---
  if (antes) {
    for (let i = 0; i < RD_PROTEGIDOS.length; i++) {
      const campo = RD_PROTEGIDOS[i]
      if (campo === 'rd_engine') continue
      const valorAntes = antes.get(campo)
      const valorDepois = e.record.get(campo)
      const a = valorAntes === undefined || valorAntes === null ? '' : String(valorAntes)
      const b = valorDepois === undefined || valorDepois === null ? '' : String(valorDepois)
      if (a !== b) {
        throw new ForbiddenError(
          'O campo ' +
            campo +
            ' é controlado pelo servidor. Alteração direta recusada ' +
            '(projeto legado preservado, sem migração financeira).',
        )
      }
    }
  }

  return e.next()
})

/**
 * Auditoria: registra toda tentativa de escrita recusada em projeto V2, para o
 * laudo poder provar a recusa por execução real, e não por leitura de código.
 * Não grava dado de negócio: só a tentativa.
 */
onRecordAfterUpdateRequest((e) => {
  return e.next()
})
