import fs from 'node:fs'
import zlib from 'node:zlib'

export function decodePng(filePath) {
  const buf = fs.readFileSync(filePath)
  let pos = 8
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  const idatChunks = []

  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos)
    const type = buf.toString('ascii', pos + 4, pos + 8)
    if (type === 'IHDR') {
      width = buf.readUInt32BE(pos + 8)
      height = buf.readUInt32BE(pos + 12)
      bitDepth = buf.readUInt8(pos + 16)
      colorType = buf.readUInt8(pos + 17)
    } else if (type === 'IDAT') {
      idatChunks.push(buf.subarray(pos + 8, pos + 8 + len))
    }
    pos += 12 + len
  }

  const decompressed = zlib.inflateSync(Buffer.concat(idatChunks))

  // Color types:
  // 0: Grayscale (1 byte)
  // 2: RGB (3 bytes)
  // 3: Indexed (1 byte)
  // 4: Grayscale + Alpha (2 bytes)
  // 6: RGBA (4 bytes)
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1
  const stride = 1 + width * channels
  const rawRgba = Buffer.alloc(width * height * 4)

  // Unfilter scanlines into intermediate buffer
  const unfilterBuf = Buffer.alloc(width * height * channels)

  for (let y = 0; y < height; y++) {
    const filter = decompressed[y * stride]
    const rowStart = y * stride + 1
    const prevRowOffset = (y - 1) * width * channels
    const currRowOffset = y * width * channels

    for (let x = 0; x < width; x++) {
      for (let c = 0; c < channels; c++) {
        let val = decompressed[rowStart + x * channels + c]
        const left = x > 0 ? unfilterBuf[currRowOffset + (x - 1) * channels + c] : 0
        const up = y > 0 ? unfilterBuf[prevRowOffset + x * channels + c] : 0
        const upLeft = x > 0 && y > 0 ? unfilterBuf[prevRowOffset + (x - 1) * channels + c] : 0

        if (filter === 1) {
          // Sub
          val = (val + left) & 0xff
        } else if (filter === 2) {
          // Up
          val = (val + up) & 0xff
        } else if (filter === 3) {
          // Average
          val = (val + Math.floor((left + up) / 2)) & 0xff
        } else if (filter === 4) {
          // Paeth
          const p = left + up - upLeft
          const pa = Math.abs(p - left)
          const pb = Math.abs(p - up)
          const pc = Math.abs(p - upLeft)
          let pr = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft
          val = (val + pr) & 0xff
        }
        unfilterBuf[currRowOffset + x * channels + c] = val
      }

      // Convert to standard RGBA (4 bytes)
      const outIdx = (y * width + x) * 4
      if (channels === 4) {
        rawRgba[outIdx] = unfilterBuf[currRowOffset + x * 4]
        rawRgba[outIdx + 1] = unfilterBuf[currRowOffset + x * 4 + 1]
        rawRgba[outIdx + 2] = unfilterBuf[currRowOffset + x * 4 + 2]
        rawRgba[outIdx + 3] = unfilterBuf[currRowOffset + x * 4 + 3]
      } else if (channels === 3) {
        rawRgba[outIdx] = unfilterBuf[currRowOffset + x * 3]
        rawRgba[outIdx + 1] = unfilterBuf[currRowOffset + x * 3 + 1]
        rawRgba[outIdx + 2] = unfilterBuf[currRowOffset + x * 3 + 2]
        rawRgba[outIdx + 3] = 255
      } else if (channels === 1) {
        const g = unfilterBuf[currRowOffset + x]
        rawRgba[outIdx] = g
        rawRgba[outIdx + 1] = g
        rawRgba[outIdx + 2] = g
        rawRgba[outIdx + 3] = 255
      }
    }
  }

  return { width, height, data: rawRgba }
}
