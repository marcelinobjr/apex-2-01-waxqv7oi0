// pocketbase/hooks/industrial_cycle_core.js
//
// APEX 2.01 — MISSÃO 5 (10/12/2026): ESTE ARQUIVO NÃO EXECUTA MAIS NADA.
//
// Histórico medido, para não se repetir o erro:
//
// 1. O núcleo do ciclo produtivo vivia aqui como `function
//    buildIndustrialCycleCore()` de NÍVEL DE ARQUIVO, e a rota process-cycle o
//    chamava esperando que fosse visível no handler. Não é: o PocketBase avalia
//    o callback do hook em POOL DE VM SEPARADO do que carrega os arquivos
//    (hooks_guide §2). Log de produção:
//      ReferenceError: buildIndustrialCycleCore is not defined
//    em 100% das chamadas — o ciclo NUNCA funcionou por este caminho.
//
// 2. A tentativa de ponte via `globalThis.buildIndustrialCycleCore = ...`
//    TAMBÉM falhou, medida nesta mesma sessão: a rota respondia
//    "Núcleo do ciclo industrial indisponível nesta instância".
//    Objetos do globalThis NÃO atravessam os pools de VM.
//
// 3. A única forma suportada é declarar o núcleo DENTRO do callback da rota.
//    Ele vive agora em industrial_orders_process_cycle.js, dentro do handler de
//    POST /backend/v1/engineering/industrial-orders/process-cycle, com a lógica
//    e as proteções IDÊNTICAS às que estavam neste arquivo.
//
// Este arquivo permanece apenas como registro da decisão. Nenhuma função é
// declarada aqui, exatamente para não reintroduzir o helper de nível de arquivo
// que a plataforma torna invisível.
