// pocketbase/hooks/rd_specifications_gateway.js
// APEX 2.01 — Engenharia V2, Etapa D2-B1: GATE DE ATIVAÇÃO do novo modelo de
// especificações técnicas + componente-alvo explícito.
//
// Responsabilidades (backend-authoritative — o cliente NÃO pode contornar):
//  1. Expor o estado da flag: GET /backend/v1/rd/specifications/activation
//     (autenticado) — a única fonte do estado de ativação. Flag vem da
//     variável de ambiente RD_SPECIFICATIONS_ENABLED (default 'false').
//  2. Bloquear o novo caminho enquanto a flag está desligada: qualquer chamada
//     que exija o novo modelo recebe o erro canônico pt-BR
//     RD_SPECIFICATIONS_DISABLED_MESSAGE.
//
// O pipeline LEGADO (rd_pipeline.js — propose, complete-research, manufacture
// e install via COMPONENTS[category] + RNG de project_seed) NÃO é tocado e
// continua funcionando normalmente com a flag desligada.
//
// Nenhum efeito esportivo, nenhuma fabricação e nenhuma despesa nesta etapa.

var RD_SPECIFICATIONS_ENABLED_ENV = 'RD_SPECIFICATIONS_ENABLED'

// Mensagem canônica única — mesma do frontend (rdTargetComponentPolicy.ts).
var RD_SPECIFICATIONS_DISABLED_MESSAGE =
  'O novo modelo de especificações técnicas ainda não está ativo nesta temporada.'

function isRdSpecificationsEnabled() {
  var raw = $os.getenv(RD_SPECIFICATIONS_ENABLED_ENV)
  if (raw === undefined || raw === null) return false
  var value = String(raw).trim().toLowerCase()
  return value === '1' || value === 'true' || value === 'yes' || value === 'on'
}

// Reuso protegido por outros hooks: expõe via $app apenas se existir.
// (cada callback da JSVM roda em pool separado; helpers vivem DENTRO do
// callback — aqui a exportação é pelo objeto global routerAdd já registrado.)

routerAdd('GET', '/backend/v1/rd/specifications/activation', function (c) {
  var auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  var enabled = isRdSpecificationsEnabled()
  return c.json(200, {
    ok: true,
    enabled: enabled,
    reason: enabled ? '' : RD_SPECIFICATIONS_DISABLED_MESSAGE,
  })
})

// ---- API interna para outros hooks (mesmo arquivo JSVM = mesmo pool) ----
// rd_pipeline.js (rota propose) importa este helper via require() do arquivo:
//   var gateway = require('rd_specifications_gateway.js')
// como os hooks rodam no mesmo pacote pb_hooks, o require resolve o módulo.
//
// Exportação de módulo na JSVM:
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    isEnabled: isRdSpecificationsEnabled,
    disabledMessage: RD_SPECIFICATIONS_DISABLED_MESSAGE,
  }
}
