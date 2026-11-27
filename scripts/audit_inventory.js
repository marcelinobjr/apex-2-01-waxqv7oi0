import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

// Helpers
function getFiles(dir) {
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter((f) => !f.startsWith('.'))
    .map((f) => path.join(dir, f))
    .filter((p) => fs.statSync(p).isFile())
}

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath)
  return crypto.createHash('sha256').update(buf).digest('hex')
}

console.log('=== AUDITORIA DE PASTAS DE ASSETS ===')

const visualFolders = [
  'emblemas',
  'equipes',
  'estruturas',
  'logo_base_programa',
  'logo_reduzida',
  'manager',
  'motores',
  'pilotos',
  'APEX2_circuitos_43/circuitos/svg',
]

const counts = {}
let totalFiles = 0

for (const dir of visualFolders) {
  const files = getFiles(dir)
  counts[dir] = files.length
  totalFiles += files.length
  console.log(`${dir}: ${files.length} arquivos`)
}
console.log(`Total de arquivos de assets nas pastas auditadas: ${totalFiles}`)

// Analisar pilotos
const pilotFiles = getFiles('pilotos')
  .map((p) => path.basename(p))
  .sort()
console.log(`Pilotos total: ${pilotFiles.length}`)
const namedPortraits = pilotFiles.filter((f) => {
  const num = parseInt(f.replace('DRV_', '').replace('.jpg', ''), 10)
  return num >= 1 && num <= 188
})
const genericPortraits = pilotFiles.filter((f) => {
  const num = parseInt(f.replace('DRV_', '').replace('.jpg', ''), 10)
  return num >= 189 && num <= 255
})
const otherPortraits = pilotFiles.filter(
  (f) => !namedPortraits.includes(f) && !genericPortraits.includes(f),
)
console.log(`Retratos DRV_0001..DRV_0188: ${namedPortraits.length}`)
console.log(`Retratos DRV_0189..DRV_0255: ${genericPortraits.length}`)
console.log(`Outros retratos: ${otherPortraits.length} ${JSON.stringify(otherPortraits)}`)

// Analisar drivers.csv
const driversCsvContent = fs.readFileSync('APEX2_catalogos_v01/drivers.csv', 'utf8')
const driverLines = driversCsvContent.split('\n').filter((l) => l.trim().length > 0)
console.log(
  `Linhas em drivers.csv: ${driverLines.length} (cabeçalho + ${driverLines.length - 1} registros)`,
)

// Parse CSV simples
function parseCsv(content) {
  const lines = content.split('\n').filter((l) => l.trim().length > 0)
  const header = lines[0].replace(/^\uFEFF/, '').split(',')
  const rows = []
  for (let i = 1; i < lines.length; i++) {
    // regex para campos CSV com vírgulas dentro de aspas
    const row = []
    let insideQuotes = false
    let field = ''
    const line = lines[i]
    for (let j = 0; j < line.length; j++) {
      const c = line[j]
      if (c === '"') {
        if (insideQuotes && line[j + 1] === '"') {
          field += '"'
          j++
        } else {
          insideQuotes = !insideQuotes
        }
      } else if (c === ',' && !insideQuotes) {
        row.push(field)
        field = ''
      } else {
        field += c
      }
    }
    row.push(field)
    const obj = {}
    header.forEach((h, idx) => {
      obj[h.trim()] = row[idx]
    })
    rows.push(obj)
  }
  return rows
}

const driverRows = parseCsv(driversCsvContent)
console.log(`Registros de drivers lidos: ${driverRows.length}`)

// Conferir Foto conferida em drivers.csv
const verifiedDrivers = []
const missingPhotoDrivers = []
const driverPhotoMap = {}

for (const d of driverRows) {
  const notes = d.notes || ''
  const match = notes.match(/Foto conferida:\s*pilotos\/(DRV_\d{4}\.jpg)/)
  if (match) {
    verifiedDrivers.push({
      driver_id: d.driver_id,
      display_name: d.display_name,
      file: match[1],
    })
    driverPhotoMap[d.driver_id] = match[1]
  } else {
    missingPhotoDrivers.push({
      driver_id: d.driver_id,
      display_name: d.display_name,
      notes: d.notes,
    })
  }
}
console.log(`Drivers com foto conferida: ${verifiedDrivers.length}`)
console.log(`Drivers sem foto conferida: ${missingPhotoDrivers.length}`)

// Checar colisões / fotos duplicadas entre os drivers
const fileToDrivers = {}
for (const v of verifiedDrivers) {
  if (!fileToDrivers[v.file]) fileToDrivers[v.file] = []
  fileToDrivers[v.file].push(v.driver_id)
}
const duplicateFiles = Object.entries(fileToDrivers).filter(([f, drvs]) => drvs.length > 1)
console.log(`Arquivos vinculados a múltiplos motoristas: ${duplicateFiles.length}`)

// Conferir os 6 pilotos especiais mencionados na especificação:
// Will Power, Oscar Piastri, Mirko Bortolotti, Robin Frijns, Sheldon van der Linde, Tom Blomqvist
const specialNames = [
  'Will Power',
  'Oscar Piastri',
  'Mirko Bortolotti',
  'Robin Frijns',
  'Sheldon van der Linde',
  'Tom Blomqvist',
]
console.log('\n--- VERIFICAÇÃO DOS PILOTOS ANTERIORMENTE CORRIGIDOS ---')
for (const name of specialNames) {
  const row = driverRows.find((d) => d.display_name.toLowerCase() === name.toLowerCase())
  if (row) {
    const match = (row.notes || '').match(/Foto conferida:\s*pilotos\/(DRV_\d{4}\.jpg)/)
    const photo = match ? match[1] : 'SEM FOTO'
    console.log(
      `${row.driver_id} | ${row.display_name} | ${photo} | notes: ${row.notes.substring(0, 70)}...`,
    )
  } else {
    console.log(`Piloto NÃO encontrado: ${name}`)
  }
}

// Analisar equipes
console.log('\n--- VERIFICAÇÃO DE EQUIPES ---')
const teamsCsv = fs.readFileSync('APEX2_catalogos_v01/teams.csv', 'utf8')
const teamRows = parseCsv(teamsCsv)
console.log(`Total de equipes no CSV: ${teamRows.length}`)
const teamCarFiles = getFiles('equipes').map((p) => path.basename(p))
const teamEmblemFiles = getFiles('emblemas').map((p) => path.basename(p))
const teamSmallLogoFiles = getFiles('logo_reduzida').map((p) => path.basename(p))
console.log(`Arquivos equipe_XXXX: ${teamCarFiles.length}`)
console.log(`Arquivos emblema_XXXX: ${teamEmblemFiles.length}`)
console.log(`Arquivos lr_XXXX: ${teamSmallLogoFiles.length}`)

// Analisar motores
console.log('\n--- VERIFICAÇÃO DE MOTORES ---')
const enginesCsv = fs.readFileSync('APEX2_catalogos_v01/engines.csv', 'utf8')
const engineRows = parseCsv(enginesCsv)
console.log(`Total de motores no CSV: ${engineRows.length}`)
const engineFiles = getFiles('motores').map((p) => path.basename(p))
console.log(`Arquivos motores/: ${engineFiles.length}`)
for (const e of engineRows) {
  const exists = fs.existsSync(e.logo_file_path)
  console.log(`${e.engine_id} | ${e.display_name} | ${e.logo_file_path} | existe: ${exists}`)
}

// Analisar managers
console.log('\n--- VERIFICAÇÃO DE MANAGERS ---')
const managersCsv = fs.readFileSync('APEX2_catalogos_v01/managers.csv', 'utf8')
const managerRows = parseCsv(managersCsv)
console.log(`Total de managers no CSV: ${managerRows.length}`)
const managerFiles = getFiles('manager').map((p) => path.basename(p))
console.log(`Arquivos manager/: ${JSON.stringify(managerFiles)}`)
for (const m of managerRows) {
  const rawPath = path.join('manager', m.image_asset_filename)
  const existsRaw = fs.existsSync(rawPath)
  console.log(
    `${m.manager_id} | ${m.display_name} | ${m.image_asset_filename} | existe direto: ${existsRaw}`,
  )
}

// Analisar estruturas
console.log('\n--- VERIFICAÇÃO DE ESTRUTURAS ---')
const structureFiles = getFiles('estruturas').map((p) => path.basename(p))
console.log(`Arquivos estruturas/: ${structureFiles.length}`)
structureFiles.forEach((f) => console.log(`  - ${f}`))

// Analisar circuitos
console.log('\n--- VERIFICAÇÃO DE CIRCUITOS ---')
const circuitsCsv = fs.readFileSync('APEX2_catalogos_v01/circuits.csv', 'utf8')
const circuitRows = parseCsv(circuitsCsv)
console.log(`Total de circuitos no CSV: ${circuitRows.length}`)
const circuitFiles = getFiles('APEX2_circuitos_43/circuitos/svg').map((p) => path.basename(p))
console.log(`Arquivos svg: ${circuitFiles.length}`)
for (const c of circuitRows) {
  const p = path.join('APEX2_circuitos_43', c.svg_path)
  const exists = fs.existsSync(p)
  if (!exists) console.log(`CIRCUITO SVG NÃO ENCONTRADO: ${c.circuit_id} ${p}`)
}
console.log(
  `Adelaide (CIR-0033) active: ${circuitRows.find((c) => c.circuit_id === 'CIR-0033')?.active}`,
)
console.log(
  `Brasília (CIR-0041) active: ${circuitRows.find((c) => c.circuit_id === 'CIR-0041')?.active}`,
)

// Analisar identidade visual (branding)
console.log('\n--- VERIFICAÇÃO DE BRANDING ---')
const brandingFiles = getFiles('logo_base_programa').map((p) => path.basename(p))
console.log(`Arquivos logo_base_programa/: ${JSON.stringify(brandingFiles)}`)
