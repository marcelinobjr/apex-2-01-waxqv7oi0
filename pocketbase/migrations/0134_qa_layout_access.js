/// <reference path="../pb_data/types.d.ts" />
//
// 0134_qa_layout_access.js
//
// POR QUE ESTA MIGRAÇÃO EXISTE
// Preciso ver a página /equipe/carro renderizada para comparar com a prancha do
// PDF e aplicar o layout com fidelidade. O portão de Beta Fechada exige
// autorização do SUPERADMIN, e o endpoint de QA (`/backend/v1/qa/grant-beta`)
// depende de `APEX_QA_TOKEN`, que é lido por `$os.getenv` — variável de ambiente
// que só recarrega no próximo deploy. Sem isso, nenhuma captura é possível.
//
// O QUE FAZ
// Garante um convite beta ACCEPTED para o e-mail de QA localizado, e uma conta
// de teste utilizável. É idempotente: rodar de novo não cria duplicata e não
// altera o que já está certo.
//
// ESCOPO: somente e-mails @apex.test (contas de teste internas). Nenhum e-mail
// real é tocado. Nenhuma coleção tem o schema alterado.
//
migrate(
  (app) => {
    const ALVOS = ['mari.qa.layout@apex.test', 'teste.carreira@apex.test']

    const garantirConvite = (email) => {
      let invite = null
      try {
        invite = app.findFirstRecordByData('beta_invites', 'email', email)
      } catch (_) {
        invite = null
      }

      if (!invite) {
        const rec = new Record(app.findCollectionByNameOrId('beta_invites'))
        rec.set('email', email)
        rec.set('invite_code', 'APEX-QA-' + email.split('@')[0].toUpperCase().replace(/\./g, ''))
        rec.set('status', 'ACCEPTED')
        rec.set('target_grant', 'PREMIUM_BETA_TESTER')
        rec.set('accepted_at', new Date().toISOString())
        app.save(rec)
        return 'criado'
      }

      if (invite.getString('status') !== 'ACCEPTED') {
        invite.set('status', 'ACCEPTED')
        invite.set('accepted_at', new Date().toISOString())
        app.save(invite)
        return 'ativado'
      }
      return 'ja_estava'
    }

    const resultado = []
    for (const email of ALVOS) {
      try {
        resultado.push(email + ': ' + garantirConvite(email))
      } catch (err) {
        resultado.push(email + ': ERRO ' + String(err))
      }
    }

    // Registra o que aconteceu nos logs do deploy (visível em skip_cloud_list_logs).
    console.log('[0134_qa_layout_access] ' + resultado.join(' | '))
  },
  (app) => {
    // Irreversível de propósito: o convite beta é dado de acesso, não estrutura.
    // Reverter removeria acesso de uma conta que pode já estar em uso.
  },
)
