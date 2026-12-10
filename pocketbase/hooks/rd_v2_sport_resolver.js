// pocketbase/hooks/rd_v2_sport_resolver.js
// REMOVIDO — dividido em dois hooks próprios:
//   rd_v2_spec_release.js    (POST /rd/v2/spec-release)
//   rd_v2_cockpit_config.js  (GET  /rd/v2/cockpit-config)
//
// O arquivo original declarava as duas rotas e deixou de carregar no runtime
// (as rotas respondiam 404). A separação elimina o problema e cada hook tem um
// escopo menor e verificável.
//
// Este arquivo fica sem nenhum routerAdd de propósito: um hook vazio é inerte e
// não quebra o boot.
