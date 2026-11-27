#!/usr/bin/env node
/**
 * scripts/verify_catalog_links.js — ASSETS-01-FINAL
 * Confere que os catálogos esportivos do repositório continuam coerentes com o
 * inventário de 433 assets: vínculos por conteúdo (coluna notes / file_path),
 * nunca por índice de array ou ordem.
 * Faz parte do pipeline de build (scripts/assets_pipeline.sh), não do app.
 */
import fs from 'node:fs'

function parseCsv(content) {
  const lines = content.split('\n').filter((l) => l.trim().length > 0)
  if (lines.length === 0) return { headers: [], rows: [] }
  const headers = lines[0].replace(/^\uFEFF/, '').split(',')
  const rows = []
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]
    const row = []
    let insideQuotes = false
    let field = ''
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
    headers.forEach((h, idx) => {
      obj[h.trim()] = row[idx] ?? ''
    })
    rows.push(obj)
  }
  return { headers, rows }
}

const errors = []

// drivers.csv: 188 vínculos de retratos "Foto conferida"
const drivers = parseCsv(fs.readFileSync('APEX2_catalogos_v01/drivers.csv', 'utf8'))
const fotoConferida = drivers.rows.filter((d) =>
  (d.notes || '').includes('Foto conferida: pilotos/DRV_'),
)
console.log(
  `drivers.csv: ${drivers.rows.length} registros; vínculos de retrato: ${fotoConferida.length}`,
)
if (fotoConferida.length !== 188) {
  errors.push(`drivers.csv: esperado 188 vínculos "Foto conferida", obtido ${fotoConferida.length}`)
}

// teams.csv: 33 equipes
const teams = parseCsv(fs.readFileSync('APEX2_catalogos_v01/teams.csv', 'utf8'))
console.log(`teams.csv: ${teams.rows.length} equipes`)
if (teams.rows.length !== 33) {
  errors.push(`teams.csv: esperado 33 equipes, obtido ${teams.rows.length}`)
}

// engines.csv: 11 motores com file_path existente
const engines = parseCsv(fs.readFileSync('APEX2_catalogos_v01/engines.csv', 'utf8'))
console.log(`engines.csv: ${engines.rows.length} motores`)
if (engines.rows.length !== 11) {
  errors.push(`engines.csv: esperado 11 motores, obtido ${engines.rows.length}`)
}
for (const e of engines.rows) {
  if (!fs.existsSync(e.logo_file_path)) {
    errors.push(`engines.csv: logo inexistente para ${e.engine_id}: ${e.logo_file_path}`)
  }
}

// circuits.csv: 43 circuitos com SVG existente (42 ativos + 2 desativados por decisão do proprietário)
const circuits = parseCsv(fs.readFileSync('APEX2_catalogos_v01/circuits.csv', 'utf8'))
console.log(`circuits.csv: ${circuits.rows.length} circuitos`)
if (circuits.rows.length !== 43) {
  errors.push(`circuits.csv: esperado 43 circuitos, obtido ${circuits.rows.length}`)
}
for (const c of circuits.rows) {
  const p = `APEX2_circuitos_43/${c.svg_path}`
  if (!fs.existsSync(p)) {
    errors.push(`circuits.csv: SVG inexistente para ${c.circuit_id}: ${p}`)
  }
}

if (errors.length > 0) {
  for (const e of errors) console.error('  ✗ ' + e)
  process.exit(1)
}
console.log('✓ Catálogos esportivos coerentes com o inventário de assets.')
