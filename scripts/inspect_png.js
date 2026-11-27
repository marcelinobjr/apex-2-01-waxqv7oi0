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

console.log(
  JSON.stringify(
    {
      width,
      height,
      bitDepth,
      colorType,
      compression,
      filterMethod,
      interlaceMethod,
      idatCount: idatChunks.length,
    },
    null,
    2,
  ),
)
