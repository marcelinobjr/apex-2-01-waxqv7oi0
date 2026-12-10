// pocketbase/hooks/rd_gp_processor_core.js
// APEX 2.01 — M1C-D: documentação da decisão de arquitetura.
//
// NÃO há núcleo compartilhado aqui, e isso é deliberado.
//
// MEDIDO NO SERVIDOR: a JSVM do PocketBase avalia cada arquivo de hook
// isoladamente. Uma função declarada em arquivo próprio NÃO fica visível dentro
// do callback de outro arquivo — o log registrou, na primeira tentativa da
// M1C-D:
//
//     ReferenceError: buildRdGpProcessorCore is not defined
//
// O padrão que ATRAVESSA arquivos é o registro de rota (`routerAdd`), porque o
// registro é global ao processo. Exportar função entre arquivos não funciona.
//
// CONSEQUÊNCIA PARA O DESENHO: existe UM único motor de processamento —
// `pocketbase/hooks/rd_m1c_b_gp_processor.js`, na rota
// `POST /backend/v1/rd/gp/process`, já homologada com 11/11 no M1C-B.
//
// O gatilho do encerramento (`rd_m1c_d_gp_close_trigger.js`) aciona ESSA rota
// por chamada interna HTTP. Assim:
//   - não há segunda cópia da lógica de avanço, débito ou idempotência;
//   - o gatilho herda todas as validações e proteções homologadas;
//   - nada pode divergir entre os dois caminhos, porque só existe um.
//
// Este arquivo permanece como registro da medição, para que a tentação de
// "extrair um núcleo" não seja repetida.
