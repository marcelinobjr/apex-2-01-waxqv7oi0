/**
 * tokens.ts — Espelho TypeScript dos tokens CSS do Design System (tokens.css).
 *
 * FONTE ÚNICA DE VERDADE: `src/design-system/tokens.css`. Este módulo é uma
 * visualização em TS para uso em scripts/canvas (SVG, recharts, estilo inline)
 * e para a galeria /qa/design-system. Se um valor mudar, muda em tokens.css e
 * aqui — mantidos sincronizados por inspeção da galeria.
 *
 * Formato: hex canônico da prancha APEX_17 (17.16), igual ao CSS. Para usar em
 * estilo inline, consuma direto (`DS.color.primary`); para classes, continue
 * usando as utilidades do tailwind.config.ts.
 */

// ===== 1. Paleta oficial do Grupo 17 (17.16) — HEX canônico =====

export const DS_COLOR = {
  background: '#0E171D',
  surface: '#101E28',
  surfaceElevated: '#152B36',
  border: '#2D5367',
  primary: '#00D9F0',
  accent: '#FFC400',
  success: '#20D69B',
  danger: '#FF183B',
  textPrimary: '#EDF2F6',
  textSecondary: '#A0B7C3',
  info: '#81BDF7',
  special: '#BF92FF',
} as const

// ===== 2. Estados interativos e semânticos (hex, espelho de tokens.css) =====

export const DS_STATE = {
  hover: {
    background: '#182933',
    surface: '#152631',
    surfaceElevated: '#1A3542',
    primary: '#33E1F3',
    border: '#3D6679',
  },
  active: {
    surface: '#122029',
    surfaceElevated: '#112229',
    primary: '#00BCD6',
  },
  selected: {
    surface: '#11303A',
    border: '#00D9F0',
  },
  focus: {
    ring: '#00D9F0',
    ringAccent: '#FFC400',
  },
  disabled: {
    opacity: 0.45,
    text: '#66818F',
    surface: '#122029',
  },
  loading: {
    primary: '#00BCD6',
    surface: '#122029',
  },
  warning: {
    base: '#FFC400',
    text: '#FFD44D',
    dim: '#997600',
  },
  error: {
    base: '#FF183B',
    text: '#FF5770',
    dim: '#990E23',
  },
  success: {
    base: '#20D69B',
    text: '#4DE4B4',
    dim: '#13805D',
  },
  info: {
    base: '#81BDF7',
    text: '#A3D1FA',
    dim: '#4D71A5',
  },
} as const

// ===== 3. Tipografia =====

export const DS_TYPE = {
  family: {
    display: "'Rajdhani', 'Inter', system-ui, sans-serif",
    body: "'Inter', system-ui, sans-serif",
  },
  size: { display: '34px', h2: '20px', h3: '18px', body: '16px', label: '13px' },
  weight: { display: 700, body: 400, label: 700 },
  lineHeight: { display: 1.15, h2: 1.25, h3: 1.3, body: 1.5 },
  trackingLabel: '0.04em',
  // Números tabulares: classificação, tempos de volta, diferenças,
  // pontuações e valores financeiros — sempre tabular-nums.
  numeric: 'font-variant-numeric: tabular-nums',
} as const

// ===== 4. Espaçamento (escala 4px), raios, alturas de controle =====

export const DS_SPACE = {
  '1': '4px',
  '2': '8px',
  '3': '12px',
  '4': '16px',
  '5': '20px',
  '6': '24px',
  '8': '32px',
  '10': '40px',
  '12': '48px',
  '16': '64px',
  '20': '80px',
} as const

export const DS_RADIUS = {
  sm: '2px',
  md: '4px',
  lg: '6px', // --radius vigente (decisão do MBJ)
  full: '9999px',
} as const

export const DS_CONTROL = {
  heightSm: '28px',
  heightMd: '36px',
  heightLg: '44px', // alvo de toque (apx-touch, mobile)
  touchTargetMin: '44px',
} as const

export const DS_BORDER_WIDTH = {
  hairline: '1px',
  strong: '2px',
} as const

// ===== 5. Cores esportivas — FORA da paleta, espelho de sportColors.ts =====

export const SPORT_COLOR = {
  tyre: {
    soft: '#EF4444',
    medium: '#FACC15',
    hard: '#F4F4F5',
    intermediate: '#22C55E',
    wet: '#3B82F6',
  },
  flags: {
    green: '#10B981',
    yellow: '#EAB308',
    red: '#DC2626',
    orange: '#F97316',
    chequered: '#0284C7',
    blue: '#0284C7',
  },
  sectors: {
    s1: '#EAB308',
    s2: '#10B981',
    s3: '#EF4444',
  },
} as const

export const DS = {
  color: DS_COLOR,
  state: DS_STATE,
  type: DS_TYPE,
  space: DS_SPACE,
  radius: DS_RADIUS,
  control: DS_CONTROL,
  borderWidth: DS_BORDER_WIDTH,
  sport: SPORT_COLOR,
} as const

export type DsColorKey = keyof typeof DS_COLOR

/** Lista plana de tokens de cor, para a galeria /qa/design-system (Etapa D). */
export const DS_TOKEN_LIST: Array<{ token: string; value: string; usage: string }> = [
  ...Object.entries(DS_COLOR).map(([k, v]) => ({
    token: `--ds-color-${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}`,
    value: v,
    usage: 'cor base da paleta APEX_17',
  })),
  ...Object.entries(DS_STATE).flatMap(([group, entries]) =>
    Object.entries(entries as Record<string, string | number>).map(([k, v]) => ({
      token: `--ds-state-${group}-${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}`,
      value: String(v),
      usage: 'estado interativo/semântico',
    })),
  ),
]
