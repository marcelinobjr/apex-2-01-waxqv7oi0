import fs from 'node:fs'
import path from 'node:path'

const files = [
  { name: 'Chuva.jpg', compound: 'WET', outName: 'tyre-wet.jpg' },
  { name: 'Duros.jpg', compound: 'HARD', outName: 'tyre-hard.jpg' },
  { name: 'Intermediário.jpg', compound: 'INTERMEDIATE', outName: 'tyre-intermediate.jpg' },
  { name: 'Macios.jpg', compound: 'SOFT', outName: 'tyre-soft.jpg' },
  { name: 'Médios.jpg', compound: 'MEDIUM', outName: 'tyre-medium.jpg' },
]

const targetDir = 'src/assets/pneus'
if (!fs.existsSync(targetDir)) {
  fs.mkdirSync(targetDir, { recursive: true })
}

async function run() {
  for (const item of files) {
    const encodedName = encodeURIComponent(item.name)
    const url = `https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/pneus/${encodedName}`
    console.log(`Baixando ${item.name} de ${url}...`)
    try {
      const res = await fetch(url)
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`)
      }
      const arrayBuf = await res.arrayBuffer()
      const buffer = Buffer.from(arrayBuf)
      const outPath = path.join(targetDir, item.outName)
      fs.writeFileSync(outPath, buffer)
      // Também salvar com o nome original limpo para garantir
      const origOutPath = path.join(targetDir, item.name)
      fs.writeFileSync(origOutPath, buffer)
      console.log(`✓ Salvo em ${outPath} (${buffer.length} bytes)`)
    } catch (err) {
      console.error(`✗ Erro ao baixar ${item.name}:`, err)
    }
  }
}

run()
