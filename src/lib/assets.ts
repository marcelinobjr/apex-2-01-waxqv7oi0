import { BRAND_ASSETS } from '@/data/brandAssets'
import {
  getDriverPortrait,
  getDriverPortraitCode,
  DRIVER_PORTRAIT_BY_ID,
  DRIVER_PORTRAITS_BASE_URL,
  DRIVER_PORTRAIT_PLACEHOLDER,
} from '@/data/driverResolver'
import { assetsResolver } from '@/services/assetsResolver'

export {
  getDriverPortrait,
  getDriverPortraitCode,
  DRIVER_PORTRAIT_BY_ID,
  DRIVER_PORTRAITS_BASE_URL,
  DRIVER_PORTRAIT_PLACEHOLDER,
}

const asset = (path: string) =>
  `https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/${path
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`

// APEX-PERF-08 — helpers de sprite para listas (evita baixar 255 pôsteres).
// O componente usa background-position para recortar a célula do sheet.
export const spriteUrl = (tipo: 'pilotos' | 'equipes' | 'emblemas') =>
  BRAND_ASSETS[('sprite-' + tipo) as keyof typeof BRAND_ASSETS]

export const SPRITE_COLS: Record<'pilotos' | 'equipes' | 'emblemas', number> = {
  pilotos: 16,
  equipes: 6,
  emblemas: 6,
}

export const assets = {
  // APEX-PERF-06 (06/11/2026) — branding servido do próprio backend em WebP.
  // Antes: Capa 2,29 MB + fundo01 1,95 MB + logo 0,59 MB = 4,75 MB só na primeira dobra.
  // Agora: 151 KB + 58 KB + 16 KB = 225 KB. Mesma arte, 21× mais leve.
  // O 404 do logoReduced também foi resolvido: aponta para o logo transparente,
  // que é o correto para fundo escuro (o arquivo antigo nunca existiu no repositório).
  branding: {
    cover: BRAND_ASSETS['marca-hero'],
    background: BRAND_ASSETS['marca-fundo'],
    logo: BRAND_ASSETS['marca-logo-solido'],
    logoTransparent: BRAND_ASSETS['marca-logo'],
    logoReduced: BRAND_ASSETS['marca-logo'],
  },
  circuit: (index: number | string) => {
    const n = typeof index === 'string' ? parseInt(index.replace(/\D/g, ''), 10) : Number(index)
    const files: Record<number, string> = {
      1: '01-Australia.svg',
      2: '02-China.svg',
      3: '03-Japao.svg',
      4: '04-Bahrein.svg',
      5: '05-Arabia_Saudita.svg',
      6: '06-Miami.svg',
      7: '07-Canada.svg',
      8: '08-Monaco.svg',
      9: '09-Barcelona.svg',
      10: '10-Madrid.svg',
      11: '11-Austria.svg',
      12: '12-Silverstone.svg',
      13: '13-Belgica.svg',
      14: '14-Hungria.svg',
      15: '15-Holanda.svg',
      16: '16-Monza.svg',
      17: '17-Azerbaijao.svg',
      18: '18-Singapura.svg',
      19: '19-USA.svg',
      20: '20-Mexico.svg',
      21: '21-Brasil.svg',
      22: '22-Las_Vegas.svg',
      23: '23-Qatar.svg',
      24: '24-Abu_Dhabi.svg',
      25: '25-Imola.svg',
      26: '26-Portimao.svg',
      27: '27-Istambul.svg',
      28: '28-Sepang.svg',
      29: '29-Nurburgring.svg',
      30: '30-Hockenheim.svg',
      31: '31-Paul_Ricard.svg',
      32: '32-Magny_Cours.svg',
      33: '33-Adelaide.svg',
      34: '34-Estoril.svg',
      35: '35-Kyalami.svg',
      36: '36-Jerez.svg',
      37: '37-Mugello.svg',
      38: '38-Indianapolis.svg',
      39: '39-Fuji.svg',
      40: '40-Jacarepagua.svg',
      41: '41-Brasilia.svg',
      42: '42-Goiania.svg',
      43: '43-Sochi.svg',
    }
    const fileName = files[n] || `${String(n).padStart(2, '0')}.svg`
    return asset(`APEX2_circuitos_43/circuitos/svg/${fileName}`)
  },
  team: (index: number | string) => {
    return assetsResolver.teamCar(index)
  },
  teamTopView: (index: number | string) => {
    return assetsResolver.teamTopView(index)
  },
  emblem: (index: number | string) => {
    return assetsResolver.teamEmblem(index)
  },
  smallLogo: (index: number | string) => {
    return assetsResolver.teamSmallLogo(index)
  },
  /**
   * Retorna o retrato canônico do piloto.
   * Suporta o ID canônico 'pil_XXXX' (resolução 1:1 comprovada) ou fallback via resolvedor.
   */
  driver: (driverIdOrIndex: number | string) => {
    return assetsResolver.driver(String(driverIdOrIndex))
  },
  engine: (index: number | string) => {
    const num = typeof index === 'string' ? index.replace(/\D/g, '') : String(index)
    return asset(`motores/motor_${num.padStart(3, '0')}.jpg`)
  },
  structure: (idOrIndexOrCode: number | string) => {
    return assetsResolver.facility(idOrIndexOrCode)
  },
  manager: (fileName: string) => {
    // Correção automática para nome do arquivo real no repositório
    const sanitized = fileName === '01-Estrategista(1).jpg' ? '01-Estrategista.jpg' : fileName
    return asset(`manager/${sanitized}`)
  },
  placeholder: (text = 'APEX') =>
    `https://img.usecurling.com/p/640/360?q=${encodeURIComponent(text)}`,
} as const

export type AssetRegistry = typeof assets
