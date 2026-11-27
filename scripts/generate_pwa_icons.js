import fs from 'node:fs'
import zlib from 'node:zlib'
import { decodePng } from './decode_png.js'

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
    }
  }
  return (c ^ 0xffffffff) >>> 0
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const t = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  const c = crc32(Buffer.concat([t, data]))
  crc.writeUInt32BE(c, 0)
  return Buffer.concat([len, t, data, crc])
}

// Generate an RGBA PNG buffer given width, height and pixel callback: (x, y) => [r, g, b, a]
export function createPng(width, height, pixelFn) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr.writeUInt8(8, 8) // bit depth 8
  ihdr.writeUInt8(6, 9) // color type RGBA (6)
  ihdr.writeUInt8(0, 10) // compression
  ihdr.writeUInt8(0, 11) // filter
  ihdr.writeUInt8(0, 12) // interlace

  const stride = 1 + width * 4
  const rawData = Buffer.alloc(height * stride)

  for (let y = 0; y < height; y++) {
    const rowOffset = y * stride
    rawData[rowOffset] = 0 // Filter type None
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixelFn(x, y)
      const pxOffset = rowOffset + 1 + x * 4
      rawData[pxOffset] = r
      rawData[pxOffset + 1] = g
      rawData[pxOffset + 2] = b
      rawData[pxOffset + 3] = a
    }
  }

  const compressed = zlib.deflateSync(rawData, { level: 9 })
  const idat = makeChunk('IDAT', compressed)
  const iend = makeChunk('IEND', Buffer.alloc(0))
  const ihdrChunk = makeChunk('IHDR', ihdr)

  return Buffer.concat([signature, ihdrChunk, idat, iend])
}

// Build a multi-image ICO file from PNG buffers
export function createIco(pngBuffers) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // Reserved
  header.writeUInt16LE(1, 2) // Type 1 = ICO
  header.writeUInt16LE(pngBuffers.length, 4) // Number of images

  const entries = []
  let offset = 6 + pngBuffers.length * 16

  for (const { width, height, buffer } of pngBuffers) {
    const entry = Buffer.alloc(16)
    entry.writeUInt8(width >= 256 ? 0 : width, 0)
    entry.writeUInt8(height >= 256 ? 0 : height, 1)
    entry.writeUInt8(0, 2) // Color count (0 = >256 colors)
    entry.writeUInt8(0, 3) // Reserved
    entry.writeUInt16LE(1, 4) // Color planes
    entry.writeUInt16LE(32, 6) // Bits per pixel
    entry.writeUInt32LE(buffer.length, 8) // Image data size
    entry.writeUInt32LE(offset, 12) // Image data offset
    entries.push(entry)
    offset += buffer.length
  }

  return Buffer.concat([header, ...entries, ...pngBuffers.map((p) => p.buffer)])
}

/**
 * Resample source image with high-quality area-averaging and bilinear interpolation.
 * Source is centered inside target square with a background color and optional rounded corners.
 */
export function renderResampledIcon({
  srcImage,
  targetSize,
  paddingPercent = 0.12,
  crop = null,
  isMaskable = false,
  bgColor = [10, 13, 18, 255], // #0a0d12 dark background
  roundedCorner = false,
}) {
  const srcW = srcImage.width
  const srcH = srcImage.height
  const srcData = srcImage.data

  const cropX = crop ? crop.x : 0
  const cropY = crop ? crop.y : 0
  const cropW = crop ? crop.width : srcW
  const cropH = crop ? crop.height : srcH

  // Calculate destination rect for the cropped content
  const maxContentDim = targetSize * (1 - 2 * paddingPercent)
  const scale = Math.min(maxContentDim / cropW, maxContentDim / cropH)

  const dstW = cropW * scale
  const dstH = cropH * scale
  const dstX = (targetSize - dstW) / 2
  const dstY = (targetSize - dstH) / 2

  const cornerR = roundedCorner && !isMaskable ? targetSize * 0.22 : 0

  return createPng(targetSize, targetSize, (outX, outY) => {
    // Check rounded corner outside
    if (cornerR > 0) {
      let dx = 0
      let dy = 0
      if (outX < cornerR) dx = cornerR - outX
      else if (outX > targetSize - cornerR) dx = outX - (targetSize - cornerR)
      if (outY < cornerR) dy = cornerR - outY
      else if (outY > targetSize - cornerR) dy = outY - (targetSize - cornerR)
      if (dx > 0 && dy > 0 && Math.hypot(dx, dy) > cornerR) {
        return [0, 0, 0, 0] // Transparent outside rounded corner
      }
    }

    // Is pixel inside content rect?
    const relX = outX - dstX
    const relY = outY - dstY

    if (relX < 0 || relX >= dstW || relY < 0 || relY >= dstH) {
      return bgColor
    }

    // Map to source crop coordinates
    const sx0 = cropX + (relX / dstW) * cropW
    const sx1 = cropX + ((relX + 1) / dstW) * cropW
    const sy0 = cropY + (relY / dstH) * cropH
    const sy1 = cropY + ((relY + 1) / dstH) * cropH

    // Area-average over [sx0, sx1] x [sy0, sy1]
    const startX = Math.max(0, Math.floor(sx0))
    const endX = Math.min(srcW - 1, Math.floor(sx1))
    const startY = Math.max(0, Math.floor(sy0))
    const endY = Math.min(srcH - 1, Math.floor(sy1))

    let sumR = 0,
      sumG = 0,
      sumB = 0,
      sumA = 0
    let totalWeight = 0

    for (let sy = startY; sy <= endY; sy++) {
      const yWeight = Math.min(sy + 1, sy1) - Math.max(sy, sy0)
      if (yWeight <= 0) continue

      for (let sx = startX; sx <= endX; sx++) {
        const xWeight = Math.min(sx + 1, sx1) - Math.max(sx, sx0)
        if (xWeight <= 0) continue

        const w = xWeight * yWeight
        const idx = (sy * srcW + sx) * 4
        sumR += srcData[idx] * w
        sumG += srcData[idx + 1] * w
        sumB += srcData[idx + 2] * w
        sumA += srcData[idx + 3] * w
        totalWeight += w
      }
    }

    if (totalWeight <= 0) {
      return bgColor
    }

    const r = Math.round(sumR / totalWeight)
    const g = Math.round(sumG / totalWeight)
    const b = Math.round(sumB / totalWeight)
    const a = Math.round(sumA / totalWeight)

    // Blend over background if source has alpha
    if (a < 255) {
      const alpha = a / 255
      const outR = Math.round(r * alpha + bgColor[0] * (1 - alpha))
      const outG = Math.round(g * alpha + bgColor[1] * (1 - alpha))
      const outB = Math.round(b * alpha + bgColor[2] * (1 - alpha))
      return [outR, outG, outB, bgColor[3]]
    }

    return [r, g, b, 255]
  })
}

export function generateAllIcons() {
  const originalPngPath = 'src/assets/monograma-ax-em-branco-e-vermelho-50dec.png'
  const src = decodePng(originalPngPath)

  // Bounds found in the original 1254x1254 image:
  // minX: 86, maxX: 1157, minY: 408, maxY: 805
  // Width: 1072, Height: 398.
  // The AX monogram has a black/dark background (#010101) with white 'A' and red 'X'.
  // We use the tight crop with a balanced safety margin so the logo is centered and prominent.
  const crop = {
    x: 75,
    y: 395,
    width: 1094,
    height: 425,
  }

  const DARK_BG = [10, 13, 18, 255] // #0a0d12 (coerente com a identidade do APEX GP Manager 2.0)

  // 1. PWA 192x192
  const pwa192 = renderResampledIcon({
    srcImage: src,
    targetSize: 192,
    paddingPercent: 0.12,
    crop,
    isMaskable: false,
    bgColor: DARK_BG,
    roundedCorner: false,
  })
  fs.writeFileSync('public/pwa-192x192.png', pwa192)

  // 2. PWA 512x512
  const pwa512 = renderResampledIcon({
    srcImage: src,
    targetSize: 512,
    paddingPercent: 0.12,
    crop,
    isMaskable: false,
    bgColor: DARK_BG,
    roundedCorner: false,
  })
  fs.writeFileSync('public/pwa-512x512.png', pwa512)

  // 3. PWA Maskable 512x512 (padding extra para safe-zone de corte circular do Android)
  const pwaMaskable = renderResampledIcon({
    srcImage: src,
    targetSize: 512,
    paddingPercent: 0.22,
    crop,
    isMaskable: true,
    bgColor: DARK_BG,
    roundedCorner: false,
  })
  fs.writeFileSync('public/pwa-maskable-512x512.png', pwaMaskable)

  // 4. Apple Touch Icon 180x180
  const appleTouchIcon = renderResampledIcon({
    srcImage: src,
    targetSize: 180,
    paddingPercent: 0.12,
    crop,
    isMaskable: false,
    bgColor: DARK_BG,
    roundedCorner: false,
  })
  fs.writeFileSync('public/apple-touch-icon.png', appleTouchIcon)

  // 5. Favicon PNGs: 16x16, 32x32, 48x48
  const fav16 = renderResampledIcon({
    srcImage: src,
    targetSize: 16,
    paddingPercent: 0.08,
    crop,
    isMaskable: false,
    bgColor: DARK_BG,
    roundedCorner: false,
  })
  fs.writeFileSync('public/favicon-16x16.png', fav16)

  const fav32 = renderResampledIcon({
    srcImage: src,
    targetSize: 32,
    paddingPercent: 0.08,
    crop,
    isMaskable: false,
    bgColor: DARK_BG,
    roundedCorner: false,
  })
  fs.writeFileSync('public/favicon-32x32.png', fav32)

  const fav48 = renderResampledIcon({
    srcImage: src,
    targetSize: 48,
    paddingPercent: 0.08,
    crop,
    isMaskable: false,
    bgColor: DARK_BG,
    roundedCorner: false,
  })

  // 6. Favicon ICO multi-resolução (16x16, 32x32, 48x48)
  const icoBuffer = createIco([
    { width: 16, height: 16, buffer: fav16 },
    { width: 32, height: 32, buffer: fav32 },
    { width: 48, height: 48, buffer: fav48 },
  ])
  fs.writeFileSync('public/favicon.ico', icoBuffer)

  console.log('[generate_pwa_icons] Todos os ícones gerados com sucesso a partir do monograma AX!')
}

generateAllIcons()
