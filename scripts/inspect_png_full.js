import fs from 'node:fs'
import zlib from 'node:zlib'

const buf = fs.readFileSync('src/assets/monograma-ax-em-branco-e-vermelho-50dec.png')

let pos = 8
let width = 0
let height = 0
let bitDepth = 0
let colorType = 0
let compression = 0
let filterMethod = 0
let interlaceMethod = 0
const idatChunks = []

while (pos < buf.length) {
  const len = buf.readUInt32BE(pos)
  const type = buf.toString('ascii', pos + 4, pos + 8)
  if (type === 'IHDR') {
    width = buf.readUInt32BE(pos + 8)
    height = buf.readUInt32BE(pos + 12)
    bitDepth = buf.readUInt8(pos + 16)
    colorType = buf.readUInt8(pos + 17)
    compression = buf.readUInt8(pos + 18)
    filterMethod = buf.readUInt8(pos + 19)
    interlaceMethod = buf.readUInt8(pos + 20)
  } else if (type === 'IDAT') {
    idatChunks.push(buf.subarray(pos + 8, pos + 8 + len))
  }
  pos += 12 + len
}

const decompressed = zlib.inflateSync(Buffer.concat(idatChunks))

// channels:
// colorType 2 = RGB (3 bytes/pixel)
// colorType 6 = RGBA (4 bytes/pixel)
// colorType 0 = Grayscale (1 byte/pixel)
// colorType 4 = Grayscale + Alpha (2 bytes/pixel)
const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1
const stride = 1 + width * channels

const raw = Buffer.alloc(width * height * channels)

for (let y = 0; y < height; y++) {
  const filter = decompressed[y * stride]
  const rowStart = y * stride + 1
  for (let x = 0; x < width; x++) {
    for (let c = 0; c < channels; c++) {
      let val = decompressed[rowStart + x * channels + c]
      if (filter === 1) {
        // Sub
        const left = x > 0 ? raw[(y * width + (x - 1)) * channels + c] : 0
        val = (val + left) & 0xff
      } else if (filter === 2) {
        // Up
        const up = y > 0 ? raw[((y - 1) * width + x) * channels + c] : 0
        val = (val + up) & 0xff
      } else if (filter === 3) {
        // Average
        const left = x > 0 ? raw[(y * width + (x - 1)) * channels + c] : 0
        const up = y > 0 ? raw[((y - 1) * width + x) * channels + c] : 0
        val = (val + Math.floor((left + up) / 2)) & 0xff
      } else if (filter === 4) {
        // Paeth
        const left = x > 0 ? raw[(y * width + (x - 1)) * channels + c] : 0
        const up = y > 0 ? raw[((y - 1) * width + x) * channels + c] : 0
        const upLeft = x > 0 && y > 0 ? raw[((y - 1) * width + (x - 1)) * channels + c] : 0
        const p = left + up - upLeft
        const pa = Math.abs(p - left),
          pb = Math.abs(p - up),
          pc = Math.abs(p - upLeft)
        let pr = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft
        val = (val + pr) & 0xff
      }
      raw[(y * width + x) * channels + c] = val
    }
  }
}

// Inspect corners, edges, center, colors
const corners = [
  { name: 'top-left (0,0)', x: 0, y: 0 },
  { name: 'top-right (w-1,0)', x: width - 1, y: 0 },
  { name: 'bottom-left (0,h-1)', x: 0, y: height - 1 },
  { name: 'bottom-right (w-1,h-1)', x: width - 1, y: height - 1 },
  { name: 'center', x: Math.floor(width / 2), y: Math.floor(height / 2) },
]

const cornerData = corners.map((c) => {
  const idx = (c.y * width + c.x) * channels
  const px = []
  for (let ch = 0; ch < channels; ch++) px.push(raw[idx + ch])
  return { ...c, pixel: px }
})

// Count distinct color buckets or background detection
let whiteCount = 0
let blackCount = 0
let redCount = 0
let transparentCount = 0

// Sample pixels across image
let minR = 255,
  maxR = 0,
  minG = 255,
  maxG = 0,
  minB = 255,
  maxB = 0
let dominantBorderColor = null

for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const idx = (y * width + x) * channels
    const r = raw[idx]
    const g = raw[idx + 1]
    const b = raw[idx + 2]
    const a = channels === 4 ? raw[idx + 3] : 255

    if (a < 128) {
      transparentCount++
    } else {
      if (r > 240 && g > 240 && b > 240) whiteCount++
      else if (r < 20 && g < 20 && b < 20) blackCount++
      else if (r > 180 && g < 50 && b < 50) redCount++
    }
  }
}

// Find bounding box of non-background pixels
// Let's assume background is the color of corners
const c0 = cornerData[0].pixel
console.log('--- PNG METADATA ---')
console.log({
  width,
  height,
  bitDepth,
  colorType,
  channels,
  corners: cornerData,
  totalPixels: width * height,
  transparentCount,
  whiteCount,
  blackCount,
  redCount,
})

// Let's also check if corner is solid black or solid dark or solid white
// Find the bounding box of non-corner color:
let minContentX = width,
  maxContentX = 0,
  minContentY = height,
  maxContentY = 0
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const idx = (y * width + x) * channels
    const r = raw[idx],
      g = raw[idx + 1],
      b = raw[idx + 2]
    // Check distance from corner 0
    const diff = Math.abs(r - c0[0]) + Math.abs(g - c0[1]) + Math.abs(b - c0[2])
    if (diff > 30) {
      if (x < minContentX) minContentX = x
      if (x > maxContentX) maxContentX = x
      if (y < minContentY) minContentY = y
      if (y > maxContentY) maxContentY = y
    }
  }
}

console.log('Content bounding box (diff > 30 from corner):', {
  minContentX,
  maxContentX,
  minContentY,
  maxContentY,
  contentW: maxContentX - minContentX + 1,
  contentH: maxContentY - minContentY + 1,
})
