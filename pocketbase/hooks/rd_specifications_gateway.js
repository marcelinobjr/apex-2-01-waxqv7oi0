// pocketbase/hooks/rd_specifications_gateway.js
// APEX 2.01 — Engenharia V2, Etapa D2-B1: GATE DE ATIVAÇÃO do novo modelo de
// especificações técnicas + componente-alvo explícito.
//
// Responsabilidades (backend-authoritative — o cliente NÃO pode contornar):
//  1. Expor o estado da flag: GET /backend/v1/rd/specifications/activation
//     (autenticado) — a única fonte do estado de ativação. Flag vem da
//     variável de ambiente RD_SPECIFICATIONS_ENABLED (default 'false').
//  2. Bloquear o novo caminho enquanto a flag estiver desligada: qualquer
//     chamada que exija o novo modelo recebe o erro canônico pt-BR
//     RD_SPECIFICATIONS_DISABLED_MESSAGE.
//
// RESTRIÇÃO DA JSVM (homologada): cada callback executa em pool separado —
// TODA função, constante e tabela de rótulos vive DENTRO do corpo do
// callback. Nada de declarações top-level além do routerAdd.
//
// O pipeline LEGADO (rd_pipeline.js — propose, complete-research, manufacture
// e install via COMPONENTS[category] + RNG de project_seed) NÃO é tocado e
// continua funcionando normalmente com a flag desligada.
//
// Nenhum efeito esportivo, nenhuma fabricação e nenhuma despesa nesta etapa.

routerAdd('GET', '/backend/v1/rd/specifications/activation', function (c) {
  // --- helpers e constantes (DENTRO do callback por exigência da JSVM) ---
  const RD_SPECIFICATIONS_ENABLED_ENV = 'RD_SPECIFICATIONS_ENABLED'
  // Mensagem canônica única — mesma do frontend (rdTargetComponentPolicy.ts).
  const RD_SPECIFICATIONS_DISABLED_MESSAGE =
    'O novo modelo de especificações técnicas ainda não está ativo nesta temporada.'

  function isRdSpecificationsEnabled() {
    const raw = $os.getenv(RD_SPECIFICATIONS_ENABLED_ENV)
    if (raw === undefined || raw === null) return false
    const value = String(raw).trim().toLowerCase()
    return value === '1' || value === 'true' || value === 'yes' || value === 'on'
  }

  // --- execução ---
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  const enabled = isRdSpecificationsEnabled()
  return c.json(200, {
    ok: true,
    enabled: enabled,
    reason: enabled ? '' : RD_SPECIFICATIONS_DISABLED_MESSAGE,
  })
})
