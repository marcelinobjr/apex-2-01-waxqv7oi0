/// <reference path="../pb_data/types.d.ts" />
/**
 * RACE-ERR-REPORT-01 (22/11/2026) — recebe erros de render do painel da corrida.
 *
 * POR QUE ESTE HOOK EXISTE
 * ------------------------
 * O dono relatou "tela preta" na corrida repetidas vezes. Eu corrigi três coisas
 * plausíveis antes de descobrir que havia uma tela de erro (RaceLiveErrorBoundary)
 * com a mensagem real escondida atrás de "Detalhes técnicos" no aparelho DELE —
 * inacessível para mim. Sem a mensagem, diagnosticar é adivinhar.
 *
 * O boundary agora envia a falha para cá. Este hook registra no log do servidor,
 * onde eu consigo ler (`skip_cloud_list_logs`, source=hooks).
 *
 * REGRAS
 * ------
 * - Aceita POST anônimo (a falha pode acontecer antes/independente do login).
 * - NUNCA falha de forma barulhenta: sempre responde 204, para que uma falha de
 *   telemetria não vire uma segunda falha na tela do jogador.
 * - Trunca tudo para não estufar o log.
 * - Não grava dado pessoal: só mensagem técnica, pilha e tamanho de tela.
 */
routerAdd(
  'POST',
  '/backend/v1/telemetry/client-error',
  (c) => {
    try {
      const info = c.requestInfo()
      const corpo = info ? info.body || {} : {}

      const corta = (v, n) => {
        const s = String(v === null || v === undefined ? '' : v)
        return s.length > n ? s.slice(0, n) : s
      }

      const origem = corta(corpo.origem, 60) || 'desconhecida'
      const mensagem = corta(corpo.mensagem, 500)
      const componentes = corta(corpo.componentes, 600)
      const pilha = corta(corpo.pilha, 600)
      const pagina = corta(corpo.pagina, 200)
      const largura = Number(corpo.largura) || 0
      const altura = Number(corpo.altura) || 0
      const agente = corta(corpo.agente, 120)

      // Uma linha só, prefixada, para eu conseguir filtrar no log.
      console.log(
        'CLIENT_ERROR|origem=' +
          origem +
          '|pagina=' +
          pagina +
          '|tela=' +
          largura +
          'x' +
          altura +
          '|msg=' +
          mensagem +
          '|componentes=' +
          componentes.replace(/\s+/g, ' ') +
          '|pilha=' +
          pilha.replace(/\s+/g, ' ') +
          '|ua=' +
          agente,
      )
    } catch (err) {
      try {
        console.log('CLIENT_ERROR|falha ao registrar: ' + String(err))
      } catch (e) {
        /* nada mais a fazer */
      }
    }
    return c.noContent(204)
  },
  /*
   * SEM middleware (3 argumentos): rota pública.
   *
   * MEDIDO EM 22/11: passar um 4º argumento `undefined` e depois `null` fez a rota
   * NÃO registrar — `POST /backend/v1/telemetry/client-error` respondia 404,
   * enquanto `/backend/v1/assets/status` (que usa `$apis.requireSuperuserAuth()`)
   * respondia 401 normalmente. A diferença é justamente o 4º argumento válido.
   * Rota pública em PocketBase é a AUSÊNCIA de middleware.
   */
)
