import fs from 'node:fs'

// Helper script to sample pixels from the uploaded image
const buf = fs.readFileSync('src/assets/monograma-ax-em-branco-e-vermelho-50dec.png')

// Minimal PNG parser
let pos = 8
let width = 0
let height = 0
while (pos < buf.length) {
  const len = buf.readUInt32BE(pos)
  const type = buf.toString('ascii', pos + 4, pos + 8)
  if (type === 'IHDR') {
    width = buf.readUInt32BE(pos + 8)
    height = buf.readUInt32BE(pos + 12)
    console.log('PNG size:', width, height)
    break
  }
  pos += 12 + len
}
