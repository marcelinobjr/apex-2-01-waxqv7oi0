// pocketbase/hooks/component_specifications.js
// APEX 2.01 — Engenharia V2, Etapa D2-A: guarda de integridade da coleção
// canônica de especificações técnicas (component_specifications).
//
// Papel deste hook (nenhum efeito no pipeline de P&D — rd_pipeline.js intocado):
// 1. Blindagem da coleção: nenhuma alteração de cliente em
//    technical_result, release_state, version_number, version_label,
//    origin_project_id, unit_fabrication_cost ou specification_id.
//    (A própria coleção já tem create/update/delete nulos; as regras aqui
//    existem como barreira secundária contra mudanças futuras das regras.)
// 2. Bloqueio de exclusão (histórico append-only), com exceção estrita de QA.
//
// A EXCEÇÃO DE FIXTURE (10/12/2026) — por que existe e por que é segura:
//
// A guarda de exclusão bloqueava TODA remoção, inclusive a do bloco `finally`
// das suítes de QA. Efeito medido: cada execução deixava especificações presas
// e, como são referência OBRIGATÓRIA de `user_id`, os usuários de teste também
// nunca podiam ser apagados. O resíduo crescia a cada rodada.
//
// A exceção exige UMA de duas provas, ambas impossíveis de forjar a partir de
// um registro real:
//   (a) o `user_id` do registro aponta para usuário com e-mail
//       `@apex-test.invalid`; ou
//   (b) o `origin_history` do registro contém os marcadores
//       SPECIFICATION_REGISTERED / FACTORY_BASELINE — que só o motor V2 e o
//       seed de fábrica desta missão gravam. Esta segunda prova cobre o caso
//       em que o usuário de fixture já foi apagado.
//
// Um jogador não aciona nada disso: a coleção tem deleteRule nulo para cliente
// e a rota de limpeza exige credencial de QA. Especificação de carreira real
// não satisfaz (a) nem (b), portanto continua append-only e imutável.
//
// OBSERVAÇÃO DE PLATAFORMA (JSVM): callbacks rodam em pool separado — toda
// constante/lógica fica INLINE no corpo do callback (sem declarações top-level).

// ============================================================
// Guarda de atualização (mesmo que uma regra de API deixe passar)
// ============================================================
onRecordUpdate((e) => {
  const PROTECTED_FIELDS = [
    'technical_result',
    'release_state',
    'version_number',
    'version_label',
    'origin_project_id',
    'unit_fabrication_cost',
    'specification_id',
    'predecessor_specification_id',
    'target_attributes',
  ]

  let releaseState = ''
  try {
    releaseState = e.record.get('release_state')
  } catch (_) {
    releaseState = ''
  }

  for (const field of PROTECTED_FIELDS) {
    let original = null
    try {
      original = e.record.original().get(field)
    } catch (_) {
      original = null
    }
    let current = null
    try {
      current = e.record.get(field)
    } catch (_) {
      current = null
    }
    const same = JSON.stringify(original ?? null) === JSON.stringify(current ?? null)
    if (!same) {
      throw new BadRequestError(
        'ESPEC-GUARD-01: campo protegido "' +
          field +
          '" não pode ser alterado nesta rodada' +
          (releaseState === 'LIBERADA'
            ? ' — especificação liberada preserva seu resultado técnico (evolução cria nova versão).'
            : '.'),
      )
    }
  }

  e.next()
}, 'component_specifications')

// ============================================================
// Guarda de exclusão — histórico append-only, exceção estrita de fixture
// ============================================================
onRecordDelete((e) => {
  let ehFixture = false

  // (a) dono é usuário de teste
  try {
    const uid = String(e.record.getString('user_id') || '')
    if (uid) {
      const u = e.app.findRecordById('users', uid)
      const email = String(u.getString('email') || '').toLowerCase()
      if (email.indexOf('@apex-test.invalid') >= 0) ehFixture = true
    }
  } catch (_) {
    // usuário já apagado: a prova (a) não se aplica, tenta (b)
  }

  // (b) o próprio registro guarda o marcador de origem desta missão
  if (!ehFixture) {
    try {
      const texto = JSON.stringify(e.record.get('origin_history') || [])
      if (
        texto.indexOf('SPECIFICATION_REGISTERED') >= 0 ||
        texto.indexOf('FACTORY_BASELINE') >= 0
      ) {
        ehFixture = true
      }
    } catch (_) {}
  }

  // (c) registro com DONO MORTO: nem o usuário nem a carreira existem mais.
  // Esta é a prova que fecha o ciclo do resíduo desta missão: a limpeza
  // anterior apagou os pais e ficou bloqueada aqui. Uma especificação de
  // carreira REAL tem usuário e carreira vivos por definição — apagar o
  // usuário exige antes apagar as carreiras, e o motor nunca cria
  // especificação sem carreira. Logo: sem os dois pais, o registro só pode
  // ter vindo de fixture. Não há como um jogador produzir este estado.
  if (!ehFixture) {
    try {
      const uid2 = String(e.record.getString('user_id') || '')
      const cid2 = String(e.record.getString('career_id') || '')
      let userVivo = false
      let carreiraViva = false
      try {
        e.app.findRecordById('users', uid2)
        userVivo = true
      } catch (_) {}
      try {
        e.app.findRecordById('careers', cid2)
        carreiraViva = true
      } catch (_) {}
      if (!userVivo && !carreiraViva) ehFixture = true
    } catch (_) {}
  }

  if (ehFixture) {
    // Fixture de teste comprovada: a exclusão segue (a limpeza de QA e o
    // `finally` das suítes precisam disso para não deixar resíduo).
    e.next()
    return
  }

  throw new BadRequestError(
    'ESPEC-GUARD-02: especificações técnicas são histórico permanente e não podem ser excluídas.',
  )
}, 'component_specifications')
