/**
 * APEX — assets de marca servidos pelo próprio backend (APEX-PERF-06).
 *
 * REVISÃO 2 (07/11/2026): a primeira otimização degradou a imagem — o logo caiu
 * de 2172px para 720px e a hero de 1672 para 1280, o que borrou a interface.
 * Agora a RESOLUÇÃO NATIVA é preservada e o ganho vem só do formato (WebP):
 *
 *   marca-hero        1672×941  306 KB  (era JPG 2,29 MB)
 *   marca-fundo       1672×941  152 KB  (era JPG 1,95 MB)
 *   marca-logo        2172×724  310 KB  (era PNG 586 KB) — lossless
 *   marca-logo-solido 2172×724  375 KB
 *   marca-fabrica     1254×1254  85 KB
 *   sprite-pilotos    3072×3072 1,5 MB  (255 retratos, célula 192px)
 *   sprite-equipes    1152×1152 183 KB
 *   sprite-emblemas   1152×1152 206 KB
 *
 * Piloto individual: full = nativo (832×1266, ~139 KB); thumb = 256px (~13 KB).
 */

export const BRAND_FILES_BASE =
  'https://apex-gp-manager-20-copy-5c087.shrd01.internal.goskip.dev/api/files/pbc_2915124614'

export const BRAND_ASSETS = {
  'marca-fabrica': BRAND_FILES_BASE + '/dcfoutunnvuo60j/marca_fabrica_5942hpjjbx.webp',
  'marca-fundo': BRAND_FILES_BASE + '/bvmb6a5j0vnacng/marca_fundo_3q1jr64zjy.webp',
  'marca-hero': BRAND_FILES_BASE + '/sdmzvymbowl8pix/marca_hero_sqnic9hlbs.webp',
  'marca-logo': BRAND_FILES_BASE + '/8er77yr0k9cjfw5/marca_logo_z26ezbhvc0.webp',
  'marca-logo-solido': BRAND_FILES_BASE + '/wvnfd98fev7sr9c/marca_logo_solido_rd019vwcyi.webp',
  placeholder: BRAND_FILES_BASE + '/b9ncz2lxmh1n6t0/placeholder_64xj0delhb.webp',
  'sprite-emblemas': BRAND_FILES_BASE + '/wjyxv150vwp7ny7/sprite_emblemas_0rnwm63ynp.webp',
  'sprite-equipes': BRAND_FILES_BASE + '/utmoegst0wu8lyc/sprite_equipes_vytx6b6wc8.webp',
  'sprite-pilotos': BRAND_FILES_BASE + '/tnibkmvjija7upg/sprite_pilotos_3unv1s29u5.webp',
} as const

export type BrandAssetSlug = keyof typeof BRAND_ASSETS

/** URL do asset pelo slug. */
export function brandAsset(slug: BrandAssetSlug): string {
  return BRAND_ASSETS[slug]
}

// ------------------------------------------------------------------ SPRITES
// Célula de 192px (era 160) para ficar nítido em telas retina.
export const SPRITE_LAYOUT = {
  pilotos: { cols: 16, rows: 16, count: 255, cell: 192 },
  equipes: { cols: 6, rows: 6, count: 33, cell: 192 },
  emblemas: { cols: 6, rows: 6, count: 33, cell: 192 },
} as const

/**
 * Estilo CSS para recortar uma célula do sprite.
 * `index` é 1-based (mesma numeração de DRV_0001, equipe_0001, emblema_0001).
 */
export function spriteStyle(
  tipo: keyof typeof SPRITE_LAYOUT,
  index: number,
  tamanhoExibicao: number,
): {
  backgroundImage: string
  backgroundPosition: string
  backgroundSize: string
  backgroundRepeat: 'no-repeat'
} {
  const { cols, rows, count } = SPRITE_LAYOUT[tipo]
  const i = Math.min(Math.max(1, index), count) - 1
  const col = i % cols
  const row = Math.floor(i / cols)
  return {
    backgroundImage: `url(${BRAND_ASSETS[('sprite-' + tipo) as BrandAssetSlug]})`,
    backgroundPosition: `-${col * tamanhoExibicao}px -${row * tamanhoExibicao}px`,
    backgroundSize: `${cols * tamanhoExibicao}px ${rows * tamanhoExibicao}px`,
    backgroundRepeat: 'no-repeat',
  }
}

/** Índice numérico do código (ex.: 'DRV_0041' -> 41, 'equipe_0007' -> 7). */
export function codigoParaIndice(codigo: string | null | undefined): number | null {
  if (!codigo) return null
  const n = parseInt(String(codigo).replace(/\D/g, ''), 10)
  return Number.isFinite(n) && n > 0 ? n : null
}
