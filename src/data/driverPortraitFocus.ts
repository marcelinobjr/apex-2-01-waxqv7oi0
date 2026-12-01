/**
 * driverPortraitFocus — onde está o ROSTO em cada retrato do catálogo
 *
 * POR QUE ESTE ARQUIVO EXISTE
 * ---------------------------
 * Os retratos oficiais são de CORPO INTEIRO (943x1672 — o piloto de pé). Num
 * círculo de 28-40px com recorte central, o que aparecia era o TRONCO e a
 * cabeça saía cortada em cima. Medido no catálogo: o rosto fica entre 13% e 31%
 * da altura, não no meio.
 *
 * COMO OS NÚMEROS FORAM OBTIDOS
 * -----------------------------
 * Detecção de pele por cor (RGB + saturação), em janela de densidade máxima no
 * terço superior, executada em CADA um dos 188 arquivos oficiais.
 *
 * Onde a detecção passou nos testes de sanidade (densidade >= 0.22, centro
 * horizontal 0.43-0.58, altura 0.11-0.36) o valor MEDIDO é usado — 97 pilotos.
 * Onde não passou (retrato com fundo colorido ou rosto fora do padrão) vale a
 * MEDIANA do catálogo — 91 pilotos. Preferir a mediana a um número duvidoso é
 * deliberado: a mediana enquadra cabeça e ombros em qualquer retrato daqui.
 *
 * `x` e `y` são FRAÇÕES da imagem (0..1). Quem consome centraliza esse ponto no
 * círculo — ver `PilotoAvatar` em `TeamSelectionCard.tsx`.
 */

/** Ponto de foco de um retrato, em frações da imagem original. */
export interface PortraitFocus {
  x: number
  y: number
}

/** Padrão para piloto fora do mapa ou sem detecção confiável: mediana. */
export const DEFAULT_PORTRAIT_FOCUS: PortraitFocus = { x: 0.51, y: 0.24 }

/**
 * Ampliação dentro do círculo. 2.2 = a janela visível é 1/2.2 da altura do
 * retrato: cabeça e ombros, não o corpo inteiro.
 */
export const PORTRAIT_ZOOM = 2.2

/** Foco por piloto — 188 entradas. */
export const DRIVER_PORTRAIT_FOCUS: Readonly<Record<string, PortraitFocus>> = Object.freeze({
  pil_0045: { x: 0.49, y: 0.15 },
  pil_0090: { x: 0.52, y: 0.27 },
  pil_0085: { x: 0.53, y: 0.31 },
  pil_0095: { x: 0.52, y: 0.26 },
  pil_0107: { x: 0.52, y: 0.29 },
  pil_0023: { x: 0.51, y: 0.24 },
  pil_0052: { x: 0.47, y: 0.14 },
  pil_0066: { x: 0.51, y: 0.24 },
  pil_0104: { x: 0.52, y: 0.29 },
  pil_0026: { x: 0.47, y: 0.15 },
  pil_0100: { x: 0.52, y: 0.28 },
  pil_0009: { x: 0.57, y: 0.15 },
  pil_0054: { x: 0.51, y: 0.24 },
  pil_0034: { x: 0.5, y: 0.17 },
  pil_0021: { x: 0.51, y: 0.24 },
  pil_0056: { x: 0.51, y: 0.24 },
  pil_0042: { x: 0.51, y: 0.24 },
  pil_0046: { x: 0.51, y: 0.24 },
  pil_0057: { x: 0.49, y: 0.13 },
  pil_0089: { x: 0.51, y: 0.24 },
  pil_0059: { x: 0.44, y: 0.14 },
  pil_0078: { x: 0.52, y: 0.16 },
  pil_0093: { x: 0.51, y: 0.24 },
  pil_0011: { x: 0.46, y: 0.16 },
  pil_0025: { x: 0.47, y: 0.15 },
  pil_0040: { x: 0.47, y: 0.14 },
  pil_0073: { x: 0.51, y: 0.24 },
  pil_0030: { x: 0.45, y: 0.14 },
  pil_0129: { x: 0.51, y: 0.24 },
  pil_0080: { x: 0.48, y: 0.15 },
  pil_0013: { x: 0.56, y: 0.17 },
  pil_0015: { x: 0.51, y: 0.32 },
  pil_0096: { x: 0.52, y: 0.27 },
  pil_0091: { x: 0.52, y: 0.27 },
  pil_0106: { x: 0.52, y: 0.28 },
  pil_0053: { x: 0.51, y: 0.24 },
  pil_0082: { x: 0.51, y: 0.24 },
  pil_0075: { x: 0.47, y: 0.15 },
  pil_0110: { x: 0.52, y: 0.3 },
  pil_0088: { x: 0.51, y: 0.24 },
  pil_0001: { x: 0.51, y: 0.24 },
  pil_0103: { x: 0.52, y: 0.29 },
  pil_0061: { x: 0.48, y: 0.17 },
  pil_0101: { x: 0.52, y: 0.27 },
  pil_0049: { x: 0.51, y: 0.24 },
  pil_0099: { x: 0.52, y: 0.27 },
  pil_0048: { x: 0.51, y: 0.17 },
  pil_0006: { x: 0.49, y: 0.17 },
  pil_0037: { x: 0.51, y: 0.24 },
  pil_0105: { x: 0.52, y: 0.28 },
  pil_0036: { x: 0.51, y: 0.24 },
  pil_0058: { x: 0.5, y: 0.13 },
  pil_0055: { x: 0.47, y: 0.13 },
  pil_0002: { x: 0.51, y: 0.24 },
  pil_0081: { x: 0.51, y: 0.24 },
  pil_0018: { x: 0.51, y: 0.24 },
  pil_0077: { x: 0.5, y: 0.17 },
  pil_0051: { x: 0.51, y: 0.32 },
  pil_0097: { x: 0.52, y: 0.28 },
  pil_0003: { x: 0.51, y: 0.21 },
  pil_0041: { x: 0.47, y: 0.15 },
  pil_0072: { x: 0.51, y: 0.24 },
  pil_0076: { x: 0.46, y: 0.15 },
  pil_0102: { x: 0.52, y: 0.27 },
  pil_0047: { x: 0.51, y: 0.24 },
  pil_0007: { x: 0.48, y: 0.2 },
  pil_0092: { x: 0.51, y: 0.24 },
  pil_0038: { x: 0.55, y: 0.13 },
  pil_0109: { x: 0.53, y: 0.28 },
  pil_0031: { x: 0.51, y: 0.24 },
  pil_0027: { x: 0.45, y: 0.19 },
  pil_0004: { x: 0.45, y: 0.16 },
  pil_0008: { x: 0.47, y: 0.14 },
  pil_0019: { x: 0.51, y: 0.24 },
  pil_0136: { x: 0.51, y: 0.24 },
  pil_0064: { x: 0.49, y: 0.2 },
  pil_0063: { x: 0.46, y: 0.14 },
  pil_0012: { x: 0.51, y: 0.24 },
  pil_0074: { x: 0.51, y: 0.24 },
  pil_0108: { x: 0.53, y: 0.28 },
  pil_0033: { x: 0.47, y: 0.15 },
  pil_0060: { x: 0.49, y: 0.2 },
  pil_0133: { x: 0.51, y: 0.26 },
  pil_0029: { x: 0.51, y: 0.24 },
  pil_0098: { x: 0.52, y: 0.29 },
  pil_0020: { x: 0.51, y: 0.24 },
  pil_0084: { x: 0.51, y: 0.24 },
  pil_0128: { x: 0.54, y: 0.34 },
  pil_0070: { x: 0.51, y: 0.24 },
  pil_0094: { x: 0.53, y: 0.27 },
  pil_0050: { x: 0.49, y: 0.17 },
  pil_0043: { x: 0.51, y: 0.24 },
  pil_0022: { x: 0.51, y: 0.24 },
  pil_0068: { x: 0.48, y: 0.13 },
  pil_0016: { x: 0.51, y: 0.24 },
  pil_0069: { x: 0.49, y: 0.16 },
  pil_0039: { x: 0.48, y: 0.27 },
  pil_0112: { x: 0.51, y: 0.24 },
  pil_0086: { x: 0.52, y: 0.27 },
  pil_0131: { x: 0.51, y: 0.24 },
  pil_0116: { x: 0.52, y: 0.13 },
  pil_0017: { x: 0.48, y: 0.27 },
  pil_0024: { x: 0.51, y: 0.24 },
  pil_0035: { x: 0.47, y: 0.17 },
  pil_0071: { x: 0.45, y: 0.15 },
  pil_0014: { x: 0.51, y: 0.24 },
  pil_0005: { x: 0.51, y: 0.13 },
  pil_0062: { x: 0.47, y: 0.11 },
  pil_0079: { x: 0.51, y: 0.24 },
  pil_0028: { x: 0.51, y: 0.24 },
  pil_0087: { x: 0.52, y: 0.26 },
  pil_0067: { x: 0.49, y: 0.31 },
  pil_0044: { x: 0.46, y: 0.15 },
  pil_0065: { x: 0.51, y: 0.24 },
  pil_0010: { x: 0.5, y: 0.15 },
  pil_0114: { x: 0.52, y: 0.3 },
  pil_0122: { x: 0.53, y: 0.34 },
  pil_0120: { x: 0.53, y: 0.33 },
  pil_0111: { x: 0.52, y: 0.29 },
  pil_0121: { x: 0.53, y: 0.34 },
  pil_0117: { x: 0.53, y: 0.33 },
  pil_0127: { x: 0.51, y: 0.24 },
  pil_0032: { x: 0.46, y: 0.2 },
  pil_0126: { x: 0.54, y: 0.34 },
  pil_0134: { x: 0.51, y: 0.25 },
  pil_0115: { x: 0.53, y: 0.31 },
  pil_0130: { x: 0.51, y: 0.24 },
  pil_0113: { x: 0.53, y: 0.3 },
  pil_0119: { x: 0.53, y: 0.34 },
  pil_0125: { x: 0.51, y: 0.24 },
  pil_0124: { x: 0.53, y: 0.34 },
  pil_0132: { x: 0.52, y: 0.31 },
  pil_0123: { x: 0.53, y: 0.34 },
  pil_0118: { x: 0.53, y: 0.33 },
  pil_0137: { x: 0.53, y: 0.2 },
  pil_0138: { x: 0.52, y: 0.16 },
  pil_0083: { x: 0.51, y: 0.24 },
  pil_0139: { x: 0.51, y: 0.24 },
  pil_0140: { x: 0.51, y: 0.24 },
  pil_0141: { x: 0.51, y: 0.24 },
  pil_0142: { x: 0.51, y: 0.24 },
  pil_0143: { x: 0.51, y: 0.24 },
  pil_0144: { x: 0.51, y: 0.24 },
  pil_0145: { x: 0.51, y: 0.24 },
  pil_0146: { x: 0.51, y: 0.24 },
  pil_0147: { x: 0.51, y: 0.24 },
  pil_0135: { x: 0.51, y: 0.24 },
  pil_0148: { x: 0.51, y: 0.24 },
  pil_0149: { x: 0.51, y: 0.24 },
  pil_0150: { x: 0.51, y: 0.24 },
  pil_0151: { x: 0.51, y: 0.24 },
  pil_0152: { x: 0.52, y: 0.31 },
  pil_0153: { x: 0.54, y: 0.16 },
  pil_0154: { x: 0.51, y: 0.24 },
  pil_0155: { x: 0.51, y: 0.24 },
  pil_0156: { x: 0.51, y: 0.24 },
  pil_0157: { x: 0.51, y: 0.25 },
  pil_0158: { x: 0.51, y: 0.24 },
  pil_0159: { x: 0.51, y: 0.24 },
  pil_0160: { x: 0.51, y: 0.24 },
  pil_0161: { x: 0.54, y: 0.3 },
  pil_0162: { x: 0.51, y: 0.24 },
  pil_0163: { x: 0.51, y: 0.24 },
  pil_0164: { x: 0.51, y: 0.24 },
  pil_0165: { x: 0.51, y: 0.24 },
  pil_0166: { x: 0.51, y: 0.24 },
  pil_0167: { x: 0.51, y: 0.24 },
  pil_0168: { x: 0.51, y: 0.24 },
  pil_0169: { x: 0.51, y: 0.24 },
  pil_0170: { x: 0.51, y: 0.24 },
  pil_0171: { x: 0.51, y: 0.24 },
  pil_0172: { x: 0.51, y: 0.24 },
  pil_0173: { x: 0.51, y: 0.24 },
  pil_0174: { x: 0.51, y: 0.24 },
  pil_0175: { x: 0.51, y: 0.24 },
  pil_0176: { x: 0.51, y: 0.24 },
  pil_0177: { x: 0.51, y: 0.24 },
  pil_0178: { x: 0.51, y: 0.24 },
  pil_0179: { x: 0.51, y: 0.24 },
  pil_0180: { x: 0.51, y: 0.24 },
  pil_0181: { x: 0.51, y: 0.24 },
  pil_0182: { x: 0.51, y: 0.24 },
  pil_0183: { x: 0.55, y: 0.21 },
  pil_0184: { x: 0.51, y: 0.24 },
  pil_0185: { x: 0.52, y: 0.21 },
  pil_0186: { x: 0.51, y: 0.24 },
  pil_0187: { x: 0.51, y: 0.24 },
  pil_0188: { x: 0.51, y: 0.24 },
})

/**
 * Foco de um piloto. Piloto desconhecido recebe o padrão — nunca `undefined`,
 * nunca lança.
 */
export function getPortraitFocus(driverId?: string | null): PortraitFocus {
  if (!driverId) return DEFAULT_PORTRAIT_FOCUS
  return DRIVER_PORTRAIT_FOCUS[driverId] || DEFAULT_PORTRAIT_FOCUS
}
