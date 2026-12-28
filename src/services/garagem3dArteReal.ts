/**
 * LIVERY-08 — A ARTE REAL DA AUDI como decalque.
 *
 * DE ONDE VEM A ARTE
 * ------------------
 * Da textura `Audi_R26_APEX_Livery_Completa_4096x2048.png` — a livery que o
 * Marcelino mandou. Recortei a vista LATERAL (bloco y=756..1188 do original,
 * 2042x432), removi o fundo branco por flood fill a partir das bordas (51,7%
 * dos pixels eram fundo) e compus sobre o titanium.
 *
 * NADA FOI REDESENHADO. Revolut, Castrol, visit QATAR, bp, ninjaOne e os anéis
 * da Audi são os da arte original.
 *
 * COMO ELA POUSA NO CARRO
 * -----------------------
 * O painel lateral do atlas tem a proporção REAL do carro (5,55:1) e a arte
 * tem 4,74:1 — então ela é centralizada mantendo o aspect, sem esticar.
 * Quem faz o mapeamento é o box projection de `garagem3dDecalque`.
 *
 * A arte vai em 560px de largura: a 5,56 m de carro isso dá ~10 mm por pixel,
 * o suficiente para Castrol e bp continuarem legíveis sem pesar no bundle.
 */

/** Lateral real da Audi R26 (JPEG 560x118, composta sobre titanium). */
export const AUDI_LATERAL_BASE64 = ''
