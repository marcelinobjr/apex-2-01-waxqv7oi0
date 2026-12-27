// src/config/garagem3dAssets.ts — GARAGEM-3D-01
// Configuração central da Garagem 3D (/garagem): URLs do modelo .glb em
// cascata, nomes fixos dos materiais do carro, compostos de pneu, presets de
// câmera e cores de fallback. Trocar os arquivos por /models/ no futuro exige
// mexer SOMENTE aqui.

export interface Garagem3dModelSource {
  label: string
  /** Ordem de tentativa: jsDelivr primeiro, raw.githubusercontent como reserva. */
  urls: string[]
}

const JSDELIVR_BASE = 'https://cdn.jsdelivr.net/gh/marcelinobjr/apex-gp-manager-2-assets@main/carro'
const RAW_BASE =
  'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-assets/main/carro'

/**
 * LIVERY-01 (26/12/2026) — O MODELO COM UV PASSA A SER O PRIMEIRO.
 *
 * MEDIDO nos três GLBs da pasta `carro/`:
 *
 *   apex_f1_2026.glb          (leve)     PINTURA_* SEM TEXCOORD_0
 *   apex_f1_2026_vitrine.glb  (vitrine)  PINTURA_* SEM TEXCOORD_0
 *   APEX_F1_2026_UV_CANDIDATO  (cand.)   PINTURA_* COM TEXCOORD_0
 *
 * Sem coordenada de textura não existe pintura por imagem — o material só aceita
 * cor sólida. Era por isso que a garagem nunca teve livery de verdade.
 *
 * E o candidato NÃO é outro carro: conferido por dentro, ele tem a MESMA
 * geometria do vitrine — 140.503 triângulos, 18 materiais, 33 nós, bbox
 * 5564 × 1425 × 1822 mm. É o vitrine com UV acrescentado. Trocar por ele não
 * muda o desenho do carro, só o habilita a receber textura.
 *
 * O URL do candidato é pinado num commit (o arquivo não está na `main`),
 * então não há jsDelivr: vai direto no raw, com o vitrine como reserva.
 */
const UV_CANDIDATO_URL =
  'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-assets/4c8d27a06c55d707648c34491b971110ab5a9045/carro/APEX_F1_2026_UV_CANDIDATO.glb'

export const GARAGEM_3D_MODEL_SOURCES = {
  vitrine: {
    label: 'Vitrine com UV (desktop ≥768px)',
    urls: [
      UV_CANDIDATO_URL,
      `${JSDELIVR_BASE}/apex_f1_2026_vitrine.glb`,
      `${RAW_BASE}/apex_f1_2026_vitrine.glb`,
    ],
  },
  leve: {
    label: 'Leve (<768px)',
    // No celular o UV vem primeiro também: sem ele não há pintura, e a pintura
    // é o ponto desta tela. O leve fica como reserva de rede.
    urls: [UV_CANDIDATO_URL, `${JSDELIVR_BASE}/apex_f1_2026.glb`, `${RAW_BASE}/apex_f1_2026.glb`],
  },
} satisfies Record<string, Garagem3dModelSource>

/** Seleciona a cascata de URLs do modelo conforme a largura da janela.
 * GARAGEM-MOBILE-01: no celular o modelo leve entra primeiro, mas a vitrine é
 * o fallback FINAL da cascata — se o leve falhar (rede/parse), o carro ainda
 * aparece. O desktop não muda: vitrine em cascata, como sempre. */
export function getGaragem3dModelUrls(isMobileViewport: boolean): string[] {
  return isMobileViewport
    ? [...GARAGEM_3D_MODEL_SOURCES.leve.urls, ...GARAGEM_3D_MODEL_SOURCES.vitrine.urls]
    : GARAGEM_3D_MODEL_SOURCES.vitrine.urls
}

// ---------------------------------------------------------------------------
// GARAGEM-UV-HOMOLOG-02 — modelo CANDIDATO com UVs (prévia, NUNCA padrão).
// URL ÚNICA, pinada no commit 4c8d27a do repo de assets, SEM cascata. A
// identificação (tamanho + SHA-256) é verificada NOS BYTES baixados antes de
// interpretar o GLB; qualquer divergência é erro explícito — nunca fallback
// silencioso para o modelo antigo.
// ---------------------------------------------------------------------------
export const GARAGEM_3D_CANDIDATE_MODEL = {
  name: 'APEX_F1_2026_UV_CANDIDATO.glb',
  url: 'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-assets/4c8d27a06c55d707648c34491b971110ab5a9045/carro/APEX_F1_2026_UV_CANDIDATO.glb',
  expectedBytes: 2753584,
  expectedSha256: '9deb3bd44aeb3b3323f4918ed5b6ecb3ec20779b771fb5395b52fc77f60bfe02',
} as const

// ---------------------------------------------------------------------------
// GARAGEM-LIVERY-02 — Texturas de livery e foto por equipe (pasta carro/ do
// repositório de assets, MESMO padrão em cascata dos GLBs).
// ---------------------------------------------------------------------------

/** Slug URL-safe de uma equipe: minúsculas, sem acento, espaços → "-", só [a-z0-9-].
 * Equipe sem nome utilizável (vazio) → null (sem livery/foto). */
export function teamLiverySlug(teamName: string | null | undefined): string | null {
  const slug = (teamName ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug.length > 0 ? slug : null
}

/** Cascata de URLs da TEXTURA de livery de uma equipe (jsDelivr → raw). */
export function getGaragem3dLiveryTextureUrls(slug: string): string[] {
  return [`${JSDELIVR_BASE}/${slug}.png`, `${RAW_BASE}/${slug}.png`]
}

/** Cascata de URLs da FOTO/logo da equipe no seletor (jsDelivr → raw). */
export function getGaragem3dTeamPhotoUrls(slug: string): string[] {
  return [`${JSDELIVR_BASE}/${slug}_foto.png`, `${RAW_BASE}/${slug}_foto.png`]
}

// ---------------------------------------------------------------------------
// Materiais do carro com nomes fixos (convenção do modelo APEX F1 2026).
// A troca é só de material.color — nada de substituir material inteiro.
// ---------------------------------------------------------------------------
export const GARAGEM_3D_MATERIAL_NAMES = {
  principal: 'PINTURA_PRINCIPAL',
  secundaria: 'PINTURA_SECUNDARIA',
  destaque: 'PINTURA_DESTAQUE',
  pneuFaixa: 'PNEU_FAIXA',
  capacete: 'CAPACETE',
} as const

export interface Garagem3dTeamStyle {
  teamName: string
  principal: string
  secundaria: string
  destaque: string
}

/** Sem carreira ativa (ou equipe sem cor): azul/cinza/verde-limão. */
export const GARAGEM_3D_DEFAULT_TEAM_STYLE: Garagem3dTeamStyle = {
  teamName: 'APEX GP',
  principal: '#18233b',
  secundaria: '#2c3139',
  destaque: '#b8f03c',
}

/** Clareia um hex misturando com branco (usado p/ derivar frisos da cor 1). */
export function lightenHex(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return hex
  const int = parseInt(m[1], 16)
  const ch = [int >> 16, (int >> 8) & 0xff, int & 0xff].map((c) =>
    Math.round(c + (255 - c) * Math.min(1, Math.max(0, amount))),
  )
  return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('')}`
}

// ---------------------------------------------------------------------------
// Compostos de pneu (trocam PNEU_FAIXA)
// ---------------------------------------------------------------------------
export interface Garagem3dTyreCompound {
  id: string
  nome: string
  cor: string
}

export const GARAGEM_3D_TYRE_COMPOUNDS: Garagem3dTyreCompound[] = [
  { id: 'macio', nome: 'Macio', cor: '#e0262b' },
  { id: 'medio', nome: 'Médio', cor: '#f2c200' },
  { id: 'duro', nome: 'Duro', cor: '#f1f1f1' },
  { id: 'intermediario', nome: 'Intermediário', cor: '#2fa84f' },
  { id: 'chuva', nome: 'Chuva', cor: '#1e73d8' },
]

export const GARAGEM_3D_DEFAULT_COMPOUND_ID = 'medio'

// ---------------------------------------------------------------------------
// Presets de câmera (posição → alvo), em metros na convenção da cena
// (Y para cima, frente do carro para −X, chão y=0).
// ---------------------------------------------------------------------------
export interface Garagem3dCameraPreset {
  id: string
  nome: string
  position: [number, number, number]
  target: [number, number, number]
}

export const GARAGEM_3D_CAMERA_PRESETS: Garagem3dCameraPreset[] = [
  {
    id: 'tres-quartos',
    nome: '3/4 Frente',
    position: [-5, 1.8, 4.4],
    target: [-0.3, 0.45, 0],
  },
  { id: 'lado', nome: 'Lado', position: [0, 0.75, 8.6], target: [0, 0.45, 0] },
  {
    id: 'traseira',
    nome: 'Traseira',
    position: [5.6, 1.7, 3.6],
    target: [0.4, 0.5, 0],
  },
  { id: 'cima', nome: 'Cima', position: [0.01, 9.6, 0], target: [0, 0.3, 0] },
  {
    id: 'cockpit',
    nome: 'Cockpit',
    position: [-1.9, 1.55, 1.25],
    target: [-0.3, 0.72, 0],
  },
]

export const GARAGEM_3D_DEFAULT_CAMERA_ID = 'tres-quartos'
