// pocketbase/migrations/0068_conta_auditoria_perf.js
// APEX-AUDIT-01 — Conta descartável de auditoria de performance + relatório de
// estado dos componentes no log.
//
// Autorizada pelo dono em 11/11/2026 ("pode usar e-mail descartáveis").
// SOMENTE CRIA usuário de auditoria e ESCREVE números no log. Não altera
// nenhum dado de jogo.
//
// A conta pode ser apagada a qualquer momento pelo painel, ou revertendo esta
// migração (o down a remove).

const EMAIL = 'sistemas.auditoria@mailinator.com'
const SENHA = 'Aud1t0r1a#Apex2026'

migrate(
  (app) => {
    // ---------- 1. Conta de auditoria ----------
    let user = null
    try {
      user = app.findFirstRecordByData('users', 'email', EMAIL)
    } catch (_) {}

    if (!user) {
      const usersCol = app.findCollectionByNameOrId('users')
      user = new Record(usersCol)
      user.setEmail(EMAIL)
      user.setPassword(SENHA)
      user.set('name', 'SISTEMAS Auditoria')
      user.set('role', 'PLAYER')
      user.set('verified', true)
      app.save(user)
      console.log('[0068] conta de auditoria criada: ' + EMAIL)
    } else {
      user.setPassword(SENHA)
      user.set('verified', true)
      app.save(user)
      console.log('[0068] conta de auditoria já existia, senha redefinida.')
    }

    // Convite beta para não travar no gate de acesso
    try {
      let inv = null
      try {
        inv = app.findFirstRecordByData('beta_invites', 'email', EMAIL)
      } catch (_) {}
      if (!inv) {
        const ic = new Record(app.findCollectionByNameOrId('beta_invites'))
        ic.set('email', EMAIL)
        ic.set('invite_code', 'AUDIT-' + Date.now().toString(36).toUpperCase())
        ic.set('status', 'ACCEPTED')
        ic.set('target_grant', 'PREMIUM_BETA_TESTER')
        ic.set('accepted_at', new Date().toISOString())
        app.save(ic)
        console.log('[0068] convite beta de auditoria criado.')
      }
    } catch (err) {
      console.log('[0068] aviso convite: ' + err)
    }

    // ---------- 2. Relatório de estado (só números no log) ----------
    function pesa(v) {
      try {
        const s = JSON.stringify(v === undefined ? null : v)
        return s ? s.length : 0
      } catch (_) {
        return -1
      }
    }

    let comps = []
    try {
      comps = app.findRecordsByFilter('car_components', '', 'id', 5000, 0)
    } catch (e) {
      console.log('[0068] erro ao listar componentes: ' + e)
    }

    let totalUsage = 0
    let totalInstall = 0
    let entradas = 0
    let maxEntradas = 0
    let podados = 0
    const porTipo = {}

    for (const c of comps) {
      const uh = c.get('usage_history')
      const ih = c.get('installation_history')
      totalUsage += pesa(uh)
      totalInstall += pesa(ih)
      const n = Array.isArray(uh) ? uh.length : 0
      entradas += n
      if (n > maxEntradas) maxEntradas = n
      if (c.get('usage_history_rollup')) podados++
      const t = c.getString('component_type') || '?'
      if (!porTipo[t]) porTipo[t] = { qtd: 0, entradas: 0, max: 0 }
      porTipo[t].qtd++
      porTipo[t].entradas += n
      if (n > porTipo[t].max) porTipo[t].max = n
    }

    let carreiras = []
    try {
      carreiras = app.findRecordsByFilter('careers', '', '-updated', 50, 0)
    } catch (_) {}

    let bytesCarreiras = 0
    for (const cr of carreiras) {
      bytesCarreiras +=
        pesa(cr.get('calendar_frozen')) +
        pesa(cr.get('rules_frozen')) +
        pesa(cr.get('teams_config_frozen'))
    }

    console.log(
      '[0068] ESTADO car_components: ' +
        comps.length +
        ' registros | usage_history total=' +
        Math.round(totalUsage / 1024) +
        ' KB | installation_history total=' +
        Math.round(totalInstall / 1024) +
        ' KB | eventos de uso=' +
        entradas +
        ' | max por peça=' +
        maxEntradas +
        ' | com rollup(0067)=' +
        podados,
    )
    console.log(
      '[0068] ESTADO careers: ' +
        carreiras.length +
        ' carreiras | blobs congelados total=' +
        Math.round(bytesCarreiras / 1024) +
        ' KB | media=' +
        (carreiras.length ? Math.round(bytesCarreiras / carreiras.length / 1024) : 0) +
        ' KB/carreira',
    )
    console.log('[0068] POR TIPO: ' + JSON.stringify(porTipo))
  },
  (app) => {
    try {
      const u = app.findFirstRecordByData('users', 'email', EMAIL)
      app.delete(u)
      console.log('[0068] down: conta de auditoria removida.')
    } catch (_) {}
    try {
      const inv = app.findFirstRecordByData('beta_invites', 'email', EMAIL)
      app.delete(inv)
    } catch (_) {}
  },
)
