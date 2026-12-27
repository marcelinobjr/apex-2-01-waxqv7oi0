// pocketbase/hooks/rd_gate_probe.js
// REMOVIDO em 27/12/2026. A sonda cumpriu o papel: mediu que todos os gates do
// P&D estavam em `false` porque as variáveis existem com o valor literal
// "false", e foi retirada junto com o secret RD_GATE_PROBE_TOKEN.
//
// Este arquivo fica como marcador vazio por um ciclo de build, porque o pod
// ainda referenciava o hook removido e a etapa de integrações falhava com
// "file not found on pod". O conteúdo é inerte (nenhum routerAdd) e o arquivo
// pode ser apagado no próximo build.
