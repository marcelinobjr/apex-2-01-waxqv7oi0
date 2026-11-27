import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

// Função para calcular sha256 sobre arquivo local
export function sha256File(filePath: string): string {
  const buf = fs.readFileSync(filePath)
  return crypto.createHash('sha256').update(buf).digest('hex')
}

// Ler dimensões básicas de PNG / JPG se possível, ou retornar 0 se não decodificado
export function getDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath)
  const ext = path.extname(filePath).toLowerCase()

  if (ext === '.png' && buf.length > 24) {
    const width = buf.readUInt32BE(16)
    const height = buf.readUInt32BE(20)
    return { width, height }
  }

  if (ext === '.jpg' || ext === '.jpeg') {
    let offset = 2
    while (offset < buf.length) {
      if (buf[offset] !== 0xff) break
      const marker = buf[offset + 1]
      if (marker === 0xc0 || marker === 0xc2) {
        const height = buf.readUInt16BE(offset + 5)
        const width = buf.readUInt16BE(offset + 7)
        return { width, height }
      }
      const len = buf.readUInt16BE(offset + 2)
      offset += 2 + len
    }
  }

  if (ext === '.svg') {
    const text = buf.toString('utf8', 0, Math.min(buf.length, 2048))
    const viewBoxMatch = text.match(
      /viewBox=["']\s*([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s*["']/,
    )
    if (viewBoxMatch) {
      return {
        width: Math.round(parseFloat(viewBoxMatch[3])),
        height: Math.round(parseFloat(viewBoxMatch[4])),
      }
    }
  }

  return { width: 0, height: 0 }
}

export function csvCell(val: unknown): string {
  if (val === undefined || val === null) return ''
  const str = String(val)
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function parseSimpleCsv(content: string): Array<Record<string, string>> {
  const lines = content.split('\n').filter((l) => l.trim().length > 0)
  if (lines.length === 0) return []
  const header = lines[0].replace(/^\uFEFF/, '').split(',')
  const rows: Array<Record<string, string>> = []
  for (let i = 1; i < lines.length; i++) {
    const row: string[] = []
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
    const obj: Record<string, string> = {}
    header.forEach((h, idx) => {
      obj[h.trim()] = row[idx] ?? ''
    })
    rows.push(obj)
  }
  return rows
}

export interface ManifestRecord {
  asset_id: string
  category: string
  file_path: string
  mime_type: string
  alt_text: string
  width_px: number
  height_px: number
  asset_version: string
  sha256: string
  source_reference: string
  rights_status: string
  active: string
  notes: string
}

export function generateManifestRecords(): ManifestRecord[] {
  const records: ManifestRecord[] = []

  // 1. BRANDING (4 arquivos)
  const brandingFiles = [
    {
      file: 'logo_base_programa/Capa.jpg',
      id: 'AST-BRD-0001',
      alt: 'Capa oficial do jogo APEX GP Manager 2.0',
      cat: 'branding',
      ref: 'APEX GP Manager 2.0',
    },
    {
      file: 'logo_base_programa/fundo01.jpg',
      id: 'AST-BRD-0002',
      alt: 'Plano de fundo oficial 01',
      cat: 'branding',
      ref: 'APEX GP Manager 2.0',
    },
    {
      file: 'logo_base_programa/Logo APEX GP Manager 2.0-transparente.png',
      id: 'AST-BRD-0003',
      alt: 'Logo APEX GP Manager 2.0 transparente',
      cat: 'branding',
      ref: 'APEX GP Manager 2.0',
    },
    {
      file: 'logo_base_programa/Logo APEX GP Manager 2.0.png',
      id: 'AST-BRD-0004',
      alt: 'Logo APEX GP Manager 2.0',
      cat: 'branding',
      ref: 'APEX GP Manager 2.0',
    },
  ]

  for (const b of brandingFiles) {
    const sha = sha256File(b.file)
    const dims = getDimensions(b.file)
    const ext = path.extname(b.file).toLowerCase()
    const mime = ext === '.png' ? 'image/png' : 'image/jpeg'
    records.push({
      asset_id: b.id,
      category: b.cat,
      file_path: b.file,
      mime_type: mime,
      alt_text: b.alt,
      width_px: dims.width,
      height_px: dims.height,
      asset_version: 'v1.0',
      sha256: sha,
      source_reference: b.ref,
      rights_status: 'proprietary',
      active: 'true',
      notes: 'Identidade visual do programa',
    })
  }

  // 2. MANAGERS (6 arquivos)
  const managersCsv = fs.readFileSync('APEX2_catalogos_v01/managers.csv', 'utf8')
  const managerRows = parseSimpleCsv(managersCsv)
  for (let i = 0; i < managerRows.length; i++) {
    const m = managerRows[i]
    const fileNum = String(m.display_order).padStart(2, '0')
    const filesInDir = fs.readdirSync('manager')
    const matchedFile = filesInDir.find((f) => f.startsWith(`${fileNum}-`))
    if (!matchedFile) throw new Error(`Arquivo não encontrado para manager ${m.manager_id}`)

    const fullPath = `manager/${matchedFile}`
    const sha = sha256File(fullPath)
    const dims = getDimensions(fullPath)
    records.push({
      asset_id: `AST-MGR-${String(i + 1).padStart(4, '0')}`,
      category: 'manager_portrait',
      file_path: fullPath,
      mime_type: 'image/jpeg',
      alt_text: `Retrato do arquétipo ${m.display_name} (${m.role})`,
      width_px: dims.width,
      height_px: dims.height,
      asset_version: 'v1.0',
      sha256: sha,
      source_reference: m.manager_id,
      rights_status: 'proprietary',
      active: m.is_enabled || 'true',
      notes: `Arquétipo ${m.archetype_code}; display_name: ${m.display_name}`,
    })
  }

  // 3. MOTORES (11 arquivos)
  const enginesCsv = fs.readFileSync('APEX2_catalogos_v01/engines.csv', 'utf8')
  const engineRows = parseSimpleCsv(enginesCsv)
  for (let i = 0; i < engineRows.length; i++) {
    const e = engineRows[i]
    const filePath = e.logo_file_path
    if (!fs.existsSync(filePath)) throw new Error(`Arquivo não existe: ${filePath}`)
    const sha = sha256File(filePath)
    const dims = getDimensions(filePath)
    records.push({
      asset_id: `AST-ENG-${String(i + 1).padStart(4, '0')}`,
      category: 'engine_logo',
      file_path: filePath,
      mime_type: 'image/jpeg',
      alt_text: `Logo da fabricante de motores ${e.display_name}`,
      width_px: dims.width,
      height_px: dims.height,
      asset_version: 'v1.0',
      sha256: sha,
      source_reference: e.engine_id,
      rights_status: 'proprietary',
      active: e.active || 'true',
      notes: `Fabricante de motor ${e.display_name} (${e.country_code})`,
    })
  }

  // 4. ESTRUTURAS (15 arquivos: 9 instalações + 6 componentes de carro/P&D)
  const structureFiles = fs
    .readdirSync('estruturas')
    .filter((f) => !f.startsWith('.'))
    .sort()
  const facilityMap: Record<string, { id: string; name: string; cat: string }> = {
    'Centro_de_Design.jpg': { id: 'STR-001', name: 'Centro de Design', cat: 'facility_photo' },
    'Cluster_CFD.jpg': { id: 'STR-002', name: 'Cluster de CFD', cat: 'facility_photo' },
    'Túnel_de_vento.jpg': { id: 'STR-003', name: 'Túnel de Vento', cat: 'facility_photo' },
    'Estrutura_industrial.jpg': {
      id: 'STR-004',
      name: 'Estrutura Industrial',
      cat: 'facility_photo',
    },
    'Fabrica.jpg': { id: 'STR-005', name: 'Fábrica Principal', cat: 'facility_photo' },
    'Centro_de_operações.jpg': {
      id: 'STR-006',
      name: 'Centro de Operações de Pista',
      cat: 'facility_photo',
    },
    'Centro_de_Pit_stop.jpg': { id: 'STR-007', name: 'Centro de Pit Stop', cat: 'facility_photo' },
    'Simulador.jpg': { id: 'STR-008', name: 'Simulador Dinâmico', cat: 'facility_photo' },
    'Academia_de_pilotos.jpg': {
      id: 'STR-009',
      name: 'Academia de Pilotos',
      cat: 'facility_photo',
    },
    'Asa_Dianteira.jpg': { id: 'COMP-AERO-FW', name: 'Asa Dianteira', cat: 'component_photo' },
    'Asa_Traseira.jpg': { id: 'COMP-AERO-RW', name: 'Asa Traseira', cat: 'component_photo' },
    'Assoalho.jpg': { id: 'COMP-AERO-FL', name: 'Assoalho', cat: 'component_photo' },
    'Laterais.jpg': { id: 'COMP-AERO-SP', name: 'Laterais / Sidepods', cat: 'component_photo' },
    'Motor.jpg': { id: 'COMP-PU-ENG', name: 'Unidade de Potência / Motor', cat: 'component_photo' },
    'suspensão.jpg': { id: 'COMP-MECH-SUS', name: 'Suspensão', cat: 'component_photo' },
  }

  let facCount = 1
  for (const file of structureFiles) {
    const meta = facilityMap[file] || { id: '', name: file, cat: 'facility_photo' }
    const fullPath = `estruturas/${file}`
    const sha = sha256File(fullPath)
    const dims = getDimensions(fullPath)
    records.push({
      asset_id: `AST-FAC-${String(facCount++).padStart(4, '0')}`,
      category: meta.cat,
      file_path: fullPath,
      mime_type: 'image/jpeg',
      alt_text: `Foto de ${meta.name}`,
      width_px: dims.width,
      height_px: dims.height,
      asset_version: 'v1.0',
      sha256: sha,
      source_reference: meta.id,
      rights_status: 'proprietary',
      active: 'true',
      notes: `${meta.cat === 'facility_photo' ? 'Instalação da equipe' : 'Componente de P&D / carro'}: ${meta.name}`,
    })
  }

  // 5. EQUIPES (33 equipes x 3 categorias: emblemas, equipes, logo_reduzida = 99 arquivos)
  const teamsCsv = fs.readFileSync('APEX2_catalogos_v01/teams.csv', 'utf8')
  const teamRows = parseSimpleCsv(teamsCsv)

  // Emblemas
  for (let i = 0; i < teamRows.length; i++) {
    const t = teamRows[i]
    const fileNum = String(i + 1).padStart(4, '0')
    const filePath = `emblemas/emblema_${fileNum}.jpg`
    if (!fs.existsSync(filePath)) throw new Error(`Emblema não encontrado: ${filePath}`)
    const sha = sha256File(filePath)
    const dims = getDimensions(filePath)
    records.push({
      asset_id: `AST-EMB-${fileNum}`,
      category: 'team_emblem',
      file_path: filePath,
      mime_type: 'image/jpeg',
      alt_text: `Emblema oficial da equipe ${t.display_name}`,
      width_px: dims.width,
      height_px: dims.height,
      asset_version: 'v1.0',
      sha256: sha,
      source_reference: t.team_id,
      rights_status: 'proprietary',
      active: t.active || 'true',
      notes: `Equipe ${t.display_name} (${t.code})`,
    })
  }

  // Carros / Team image
  for (let i = 0; i < teamRows.length; i++) {
    const t = teamRows[i]
    const fileNum = String(i + 1).padStart(4, '0')
    const filePath = `equipes/equipe_${fileNum}.jpg`
    if (!fs.existsSync(filePath)) throw new Error(`Carro de equipe não encontrado: ${filePath}`)
    const sha = sha256File(filePath)
    const dims = getDimensions(filePath)
    records.push({
      asset_id: `AST-CAR-${fileNum}`,
      category: 'team_car',
      file_path: filePath,
      mime_type: 'image/jpeg',
      alt_text: `Carro e pintura oficial da equipe ${t.display_name}`,
      width_px: dims.width,
      height_px: dims.height,
      asset_version: 'v1.0',
      sha256: sha,
      source_reference: t.team_id,
      rights_status: 'proprietary',
      active: t.active || 'true',
      notes: `Pintura e vista do carro da equipe ${t.display_name}`,
    })
  }

  // Logo reduzida
  for (let i = 0; i < teamRows.length; i++) {
    const t = teamRows[i]
    const fileNum = String(i + 1).padStart(4, '0')
    const filePath = `logo_reduzida/lr_${fileNum}.jpg`
    if (!fs.existsSync(filePath)) throw new Error(`Logo reduzida não encontrada: ${filePath}`)
    const sha = sha256File(filePath)
    const dims = getDimensions(filePath)
    records.push({
      asset_id: `AST-LGR-${fileNum}`,
      category: 'team_small_logo',
      file_path: filePath,
      mime_type: 'image/jpeg',
      alt_text: `Logo reduzida da equipe ${t.display_name}`,
      width_px: dims.width,
      height_px: dims.height,
      asset_version: 'v1.0',
      sha256: sha,
      source_reference: t.team_id,
      rights_status: 'proprietary',
      active: t.active || 'true',
      notes: `Logo reduzida para placar e interface da equipe ${t.display_name}`,
    })
  }

  // 6. CIRCUITOS (43 arquivos SVG)
  const circuitsCsv = fs.readFileSync('APEX2_catalogos_v01/circuits.csv', 'utf8')
  const circuitRows = parseSimpleCsv(circuitsCsv)
  for (let i = 0; i < circuitRows.length; i++) {
    const c = circuitRows[i]
    const filePath = path.join('APEX2_circuitos_43', c.svg_path)
    if (!fs.existsSync(filePath)) throw new Error(`SVG de circuito não encontrado: ${filePath}`)
    const sha = sha256File(filePath)
    const dims = getDimensions(filePath)
    const circuitNum = c.circuit_id.replace('CIR-', '')
    records.push({
      asset_id: `AST-TRK-${circuitNum}`,
      category: 'circuit_svg',
      file_path: filePath,
      mime_type: 'image/svg+xml',
      alt_text: `Traçado vetorial SVG do ${c.display_name}`,
      width_px: dims.width,
      height_px: dims.height,
      asset_version: 'v3.0',
      sha256: sha,
      source_reference: c.circuit_id,
      rights_status: 'MIT',
      active: c.active || 'true',
      notes: `Traçado ${c.display_name} (${c.city}, ${c.country_code}); status: ${c.active === 'true' ? 'ativo' : 'inativo'}`,
    })
  }

  // 7. PILOTOS (255 retratos: 188 pilotos oficiais vinculados + 67 retratos genéricos reservados)
  const driversCsv = fs.readFileSync('APEX2_catalogos_v01/drivers.csv', 'utf8')
  const driverRows = parseSimpleCsv(driversCsv)

  const drvToDriver: Record<string, Record<string, string>> = {}
  for (const d of driverRows) {
    const match = (d.notes || '').match(/Foto conferida:\s*pilotos\/(DRV_\d{4}\.jpg)/)
    if (match) {
      drvToDriver[match[1]] = d
    }
  }

  // 188 retratos nomeados (DRV_0001 a DRV_0188)
  for (let num = 1; num <= 188; num++) {
    const fileName = `DRV_${String(num).padStart(4, '0')}.jpg`
    const filePath = `pilotos/${fileName}`
    if (!fs.existsSync(filePath)) throw new Error(`Retrato de piloto não encontrado: ${filePath}`)
    const sha = sha256File(filePath)
    const dims = getDimensions(filePath)
    const driver = drvToDriver[fileName]
    if (!driver) throw new Error(`Piloto não encontrado para ${fileName}`)

    records.push({
      asset_id: `AST-DRV-${String(num).padStart(4, '0')}`,
      category: 'driver_portrait',
      file_path: filePath,
      mime_type: 'image/jpeg',
      alt_text: `Retrato oficial de ${driver.display_name}`,
      width_px: dims.width,
      height_px: dims.height,
      asset_version: 'v1.0',
      sha256: sha,
      source_reference: driver.driver_id,
      rights_status: 'proprietary',
      active: driver.active || 'true',
      notes: `Piloto oficial: ${driver.display_name} (${driver.nationality_code}); ID: ${driver.driver_id}`,
    })
  }

  // 67 retratos genéricos reservados (DRV_0189 a DRV_0255)
  for (let num = 189; num <= 255; num++) {
    const fileName = `DRV_${String(num).padStart(4, '0')}.jpg`
    const filePath = `pilotos/${fileName}`
    if (!fs.existsSync(filePath)) throw new Error(`Retrato genérico não encontrado: ${filePath}`)
    const sha = sha256File(filePath)
    const dims = getDimensions(filePath)

    records.push({
      asset_id: `AST-DRV-${String(num).padStart(4, '0')}`,
      category: 'driver_portrait_generic',
      file_path: filePath,
      mime_type: 'image/jpeg',
      alt_text: `Retrato genérico reservado para novatos #${num}`,
      width_px: dims.width,
      height_px: dims.height,
      asset_version: 'v1.0',
      sha256: sha,
      source_reference: '',
      rights_status: 'proprietary',
      active: 'true',
      notes: `Retrato genérico reservado para geração de pilotos novatos/academia`,
    })
  }

  return records
}

export function writeCanonicalManifest(): ManifestRecord[] {
  const records = generateManifestRecords()
  const headers = [
    'asset_id',
    'category',
    'file_path',
    'mime_type',
    'alt_text',
    'width_px',
    'height_px',
    'asset_version',
    'sha256',
    'source_reference',
    'rights_status',
    'active',
    'notes',
  ]

  let csvOutput = headers.join(',') + '\n'
  for (const r of records) {
    const line = headers.map((h) => csvCell((r as unknown as Record<string, unknown>)[h])).join(',')
    csvOutput += line + '\n'
  }

  const targetPath = 'APEX2_catalogos_v01/assets_manifest.csv'
  fs.writeFileSync(targetPath, csvOutput, 'utf8')
  console.log(`[ASSETS-01] Gravado ${targetPath} com ${records.length} registros canônicos.`)
  return records
}
