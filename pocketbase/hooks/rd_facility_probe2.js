// pocketbase/hooks/rd_facility_probe2.js
// SONDA REMOVIDA em 27/12/2026 — já cumpriu o papel.
//
// O que ela mediu (e que mudou o diagnóstico): `record.get('facilities_state')`
// neste PocketBase devolve um ARRAY DE BYTES ([123,34,99,102,100,...]), não
// objeto e não string. Por isso `typeof === 'object'` e `typeof === 'string'`
// davam falso nos quatro hooks de P&D e o mapa de instalações ficava vazio.
// `getString()` entrega o JSON de verdade (163 caracteres nesta carreira).
//
// Este arquivo fica como marcador inerte (nenhum routerAdd) por um ciclo de
// build, porque o pod ainda referenciava o hook removido. Apagar no próximo.
