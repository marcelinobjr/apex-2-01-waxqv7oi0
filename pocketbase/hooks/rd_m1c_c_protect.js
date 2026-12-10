/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-V2-M1C-C — proteção server-side dos projetos V2.
 *
 * Defesa em profundidade sobre `rd_projects`, SEM quebrar o consumidor legado.
 *
 * Campos protegidos (o cliente não altera por conta própria):
 *   spent_cash, spend_cap_used, released_cash, released_cap, progress_pct,
 *   result_detail, result_seed, result_rolled_at, outcome_quality,
 *   attribute_boost, installed_component_id, manufactured_component_id,
 *   status_canonical, status e rd_engine
 *
 * Regras por discriminador:
 *   rd_engine = 'v2'      -> escrita de USUÁRIO recusada por inteiro. Só o
 *                            servidor (processador de GP, hooks com actAs admin)
 *                            altera.
 *   rd_engine = 'legacy'  -> escrita de usuário continua liberada nos campos que
 *                            o legado usa hoje (`rounds_remaining`,
 *                            `status_canonical`), preservando o jogo em
 *                            produção. Financeiro e discriminador ficam travados.
 *   rd_engine             -> nunca trocado por usuário, em nenhum sentido
 *                            (v2->legacy escaparia do processador; legacy->v2
 *                            ativaria V2 sem migração financeira).
 *
 * ATIVAÇÃO: RD_V2_PROJECTS_LOCKED, desligada por padrão. Com a flag fora do ar
 * o comportamento é idêntico ao de hoje.
 *
 * Toda a lógica inline: a JSVM do PocketBase executa cada callback em pool
 * separado e não enxerga declaração de topo.
 */

onRecordUpdateRequest((e) => {
  // Só intercepta requisição de API com usuário autenticado. Escrita interna do
  // servidor segue o fluxo normal.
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

  // Carreira de FIXTURE pode pedir a proteção para si mesma: o selftest grava
  // rules_frozen.qa_projects_locked = true na carreira que ele cria, e só nela.
  // Carreira real não tem esse marcador, logo a proteção de teste não vaza para
  // jogador nenhum.
  let fixtureLocked = false
  try {
    const careerIdF = String(e.record.getString('career_id') || '')
    if (careerIdF) {
      const carF = $app.findRecordById('careers', careerIdF)
      let regrasF = {}
      try {
        regrasF = JSON.parse(carF.get('rules_frozen') || '{}') || {}
      } catch (_) {
        regrasF = {}
      }
      fixtureLocked = regrasF.qa_projects_locked === true
    }
  } catch (_) {
    fixtureLocked = false
  }

  if (!ativo && !fixtureLocked) return e.next()

  const antes = e.record.original()
  const engineOriginal = antes ? String(antes.getString('rd_engine') || '') : ''
  const engineNovo = String(e.record.getString('rd_engine') || '')

  // --- discriminador: nunca muda por usuário ---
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

  // --- projeto legado: financeiro e resultado travados; progresso liberado ---
  // O que o legado realmente escreve hoje (teamManagement.ts) é
  // rounds_remaining e status_canonical: esses seguem livres para não quebrar.
  const protegidosLegado = [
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
  ]
  if (antes) {
    for (let i = 0; i < protegidosLegado.length; i++) {
      const campo = protegidosLegado[i]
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
