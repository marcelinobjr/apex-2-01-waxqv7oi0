#!/usr/bin/env node
/**
 * scripts/verify_manifest.js — ASSETS-01-FINAL (verificação obrigatória pós-geração) /
 * revisão ASSETS-02A
 *
 * Lê APEX2_catalogos_v01/assets_manifest.csv diretamente do disco e executa:
 *  1. Contagem de registros de dados (esperado: 433).
 *  2. Confirmação das 13 colunas canônicas (nome e ordem).
 *  3. Confirmação de que todo file_path existe fisicamente no repositório.
 *  4. Recálculo de SHA-256 sobre o conteúdo físico e comparação com a coluna sha256.
 *  5. Ausência de asset_id duplicado.
 *  6. Contagem por categoria contra os valores canônicos do inventário.
 *  7. Conferência dos 188 vínculos de pilotos (source_reference == driver_id de drivers.csv,
 *     resolvido pela coluna "Foto conferida: pilotos/DRV_XXXX.jpg" em notes — nunca por índice).
 *  8. Coerência dos vínculos canônicos de equipes e motores.
 *  9. Pendências registradas: direitos de origem não comprovados são listados, sem licenças fictícias.
 * 10. (--replay) Reexecuta scripts/generate_manifest.js e confere que o CSV gravado permanece
 *     byte-idêntico (determinismo da geração).
 *
 * ASSETS-02A: TODA a verificação vive dentro de verifyManifest({ replay }) — nada roda
 * no topo de módulo e NENHUM process.exit existe dentro da função. A função RETORNA
 * { erros, rows, pathsOk, hashesOk, idsUnicos, categoryCounts } para que o pipeline
 * (scripts/run_manifest_pipeline.js) possa decidir entre falhar (QA) ou regenerar.
 *
 * Uso: node scripts/verify_manifest.js [--replay]
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const MANIFEST = 'APEX2_catalogos_v01/assets_manifest.csv'
const EXPECTED_HEADERS = [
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
const EXPECTED_CATEGORY_COUNTS = {
  branding: 4,
  manager_portrait: 6,
  engine_logo: 11,
  facility_photo: 9,
  component_photo: 6,
  team_emblem: 33,
  team_car: 33,
  team_small_logo: 33,
  circuit_svg: 43,
  driver_portrait: 188,
  driver_portrait_generic: 67,
}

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

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath)
  return crypto.createHash('sha256').update(buf).digest('hex')
}

export async function verifyManifest({ replay: withReplay = false } = {}) {
  const erros = []

  console.log('=== ASSETS-01: VERIFICAÇÃO DO MANIFESTO (leitura direta do disco) ===')

  if (!fs.existsSync(MANIFEST)) {
    erros.push(`${MANIFEST} não existe no disco.`)
    return { erros, rows: [], pathsOk: 0, hashesOk: 0, idsUnicos: 0, categoryCounts: {} }
  }

  const diskBytes = fs.readFileSync(MANIFEST)
  const { headers, rows } = parseCsv(diskBytes.toString('utf8'))

  // --- 1/2. Colunas e contagem ---
  console.log(`\n[1] Colunas no cabeçalho: ${headers.length}`)
  console.log(`[2] Registros de dados: ${rows.length}`)

  if (JSON.stringify(headers) !== JSON.stringify(EXPECTED_HEADERS)) {
    erros.push(
      `Cabeçalho divergente. Esperado: ${JSON.stringify(EXPECTED_HEADERS)} | Obtido: ${JSON.stringify(headers)}`,
    )
  } else {
    console.log('    ✓ 13 colunas canônicas confirmadas na ordem exata.')
  }
  if (rows.length !== 433) {
    erros.push(`Quantidade de registros esperada 433, obtida ${rows.length}.`)
  } else {
    console.log('    ✓ 433 registros de dados confirmados.')
  }

  // --- 3/4/5. Caminhos, hashes e IDs ---
  const seenIds = new Map()
  const categoryCounts = {}
  let pathsOk = 0
  let hashesOk = 0

  for (const r of rows) {
    categoryCounts[r.category] = (categoryCounts[r.category] || 0) + 1
    if (seenIds.has(r.asset_id)) {
      erros.push(`asset_id duplicado: ${r.asset_id} (${r.file_path} e ${seenIds.get(r.asset_id)})`)
    }
    seenIds.set(r.asset_id, r.file_path)

    const exists = fs.existsSync(r.file_path)
    if (!exists) {
      erros.push(`file_path inexistente: ${r.asset_id} -> ${r.file_path}`)
      continue
    }
    pathsOk++

    if (!/^[0-9a-f]{64}$/.test(r.sha256)) {
      erros.push(`sha256 fora do formato hex-64 para ${r.asset_id}`)
    } else {
      const actual = sha256File(r.file_path)
      if (actual !== r.sha256) {
        erros.push(`SHA-256 divergente para ${r.asset_id} (${r.file_path})`)
      } else {
        hashesOk++
      }
    }

    if (!/^AST-[A-Z]{3}-\d{4}$/.test(r.asset_id)) {
      erros.push(`asset_id fora do padrão AST-XXX-NNNN: "${r.asset_id}"`)
    }
  }

  console.log(`[3] Caminhos existentes: ${pathsOk}/${rows.length}`)
  console.log(`[4] Hashes SHA-256 recalculados e coincidentes: ${hashesOk}/${rows.length}`)
  console.log(`[5] IDs duplicados: ${rows.length - seenIds.size} (esperado 0)`)

  // --- 6. Categorias canônicas ---
  console.log('\n[6] Contagem por categoria:')
  for (const [cat, expected] of Object.entries(EXPECTED_CATEGORY_COUNTS)) {
    const got = categoryCounts[cat] || 0
    console.log(`    ${got === expected ? '✓' : '✗'} ${cat}: ${got} (esperado ${expected})`)
    if (got !== expected) erros.push(`Categoria ${cat}: esperado ${expected}, obtido ${got}`)
  }
  for (const c of Object.keys(categoryCounts)) {
    if (!(c in EXPECTED_CATEGORY_COUNTS)) {
      erros.push(`Categoria não canônica encontrada: ${c} (${categoryCounts[c]})`)
    }
  }

  // --- 7. 188 vínculos de pilotos contra drivers.csv (por conteúdo, não por índice) ---
  console.log('\n[7] Vínculos de pilotos (drivers.csv):')
  const driversCsv = parseCsv(fs.readFileSync('APEX2_catalogos_v01/drivers.csv', 'utf8'))
  const drvByFile = new Map()
  let fotoConferidaCount = 0
  for (const d of driversCsv.rows) {
    const m = (d.notes || '').match(/Foto conferida:\s*pilotos\/(DRV_\d{4}\.jpg)/)
    if (m) {
      fotoConferidaCount++
      if (drvByFile.has(m[1])) {
        erros.push(`drivers.csv: dois drivers vinculados ao mesmo retrato (${m[1]})`)
      }
      drvByFile.set(m[1], d.driver_id)
    }
  }
  console.log(`    Vínculos "Foto conferida" em drivers.csv: ${fotoConferidaCount}`)

  const driverRows = rows.filter((r) => r.category === 'driver_portrait')
  let linksOk = 0
  for (const r of driverRows) {
    const base = path.basename(r.file_path)
    const expectedDriverId = drvByFile.get(base)
    if (!expectedDriverId) {
      erros.push(`Sem vínculo em drivers.csv para ${base}`)
      continue
    }
    if (r.source_reference !== expectedDriverId) {
      erros.push(
        `Vínculo divergente em ${r.asset_id}: manifest ${r.source_reference} != drivers.csv ${expectedDriverId}`,
      )
      continue
    }
    if (!r.notes.includes(expectedDriverId)) {
      erros.push(`notes de ${r.asset_id} não cita o driver_id ${expectedDriverId}`)
      continue
    }
    linksOk++
  }
  console.log(`    Vínculos piloto→retrato conferidos no manifesto: ${linksOk}/188`)
  if (linksOk !== 188) erros.push(`Vínculos de pilotos: esperado 188, obtido ${linksOk}`)

  // --- 8. Coerência dos vínculos de equipes e motores ---
  console.log('\n[8] Coerência dos vínculos de equipes e motores:')
  const teamsCsv = parseCsv(fs.readFileSync('APEX2_catalogos_v01/teams.csv', 'utf8'))
  const teamIds = new Set(teamsCsv.rows.map((t) => t.team_id))
  let teamLinkOk = 0
  for (const r of rows) {
    if (!r.category.startsWith('team_')) continue
    if (!teamIds.has(r.source_reference)) {
      erros.push(`source_reference de equipe inválido em ${r.asset_id}: ${r.source_reference}`)
      continue
    }
    teamLinkOk++
  }
  console.log(`    Vínculos de equipe conferidos (source_reference ∈ teams.csv): ${teamLinkOk}/99`)

  const enginesCsv = parseCsv(fs.readFileSync('APEX2_catalogos_v01/engines.csv', 'utf8'))
  const engineIds = new Set(enginesCsv.rows.map((e) => e.engine_id))
  let engineLinkOk = 0
  for (const r of rows) {
    if (r.category !== 'engine_logo') continue
    if (!engineIds.has(r.source_reference)) {
      erros.push(`source_reference de motor inválido em ${r.asset_id}: ${r.source_reference}`)
      continue
    }
    const csvRow = enginesCsv.rows.find((e) => e.engine_id === r.source_reference)
    if (path.normalize(csvRow.logo_file_path) !== path.normalize(r.file_path)) {
      erros.push(
        `file_path de ${r.asset_id} diverge de engines.csv: ${r.file_path} != ${csvRow.logo_file_path}`,
      )
      continue
    }
    engineLinkOk++
  }
  console.log(`    Vínculos de motor conferidos (file_path == engines.csv): ${engineLinkOk}/11`)

  // --- 9. Pendências ---
  console.log('\n[9] Pendências registradas:')
  console.log(
    `    - rights_status=proprietary (origem/direitos não comprovados): ${rows.filter((r) => r.rights_status === 'proprietary').length} registros (pendência de licenciamento).`,
  )
  console.log(
    `    - rights_status=MIT (SVG de circuitos, origem documentada em circuits.csv): ${rows.filter((r) => r.rights_status === 'MIT').length} registros.`,
  )
  const genericPortraits = rows.filter((r) => r.category === 'driver_portrait_generic')
  console.log(
    `    - ${genericPortraits.length} retratos genéricos reservados (DRV_0189–DRV_0255), sem vínculo de piloto (por design).`,
  )
  const pendenteRef = rows.filter((r) => r.source_reference === '')
  if (pendenteRef.length !== 67) {
    erros.push(
      `Retratos sem source_reference (genéricos): esperado 67, obtido ${pendenteRef.length}`,
    )
  }

  // --- Resumo ---
  console.log('\n=== RESUMO DA VERIFICAÇÃO ===')
  console.log(`Registros: ${rows.length} | Caminhos válidos: ${pathsOk} | Hashes OK: ${hashesOk}`)
  console.log(`IDs únicos: ${seenIds.size}`)
  console.log(`Erros bloqueantes: ${erros.length}`)

  // --- 10. Repetição (determinismo) ---
  // Reexecuta a MESMA função de geração (importada de generate_manifest.js) e compara
  // o CSV no disco byte a byte — sem depender de spawn de processo ou caminho absoluto.
  // Só roda quando a verificação base passou (mesmo comportamento do CLI original,
  // que só chegava aqui sem erros). Erros do replay entram no MESMO array de erros —
  // nenhum process.exit dentro da função.
  if (withReplay) {
    if (erros.length > 0) {
      console.log('\n[10] Determinismo (replay) NÃO executado: há erros bloqueantes acima.')
    } else {
      console.log('\n[10] Reexecutando a geração (buildManifest) para conferir determinismo...')
      const snapBefore = crypto.createHash('sha256').update(diskBytes).digest('hex')
      try {
        const generate = await import('./generate_manifest.js')
        generate.buildManifest()
      } catch (e) {
        erros.push('Falha ao reexecutar a geração: ' + (e && e.message ? e.message : String(e)))
      }
      if (erros.length === 0) {
        const after = fs.readFileSync(MANIFEST)
        const snapAfter = crypto.createHash('sha256').update(after).digest('hex')
        console.log(`    SHA do CSV antes:  ${snapBefore}`)
        console.log(`    SHA do CSV depois: ${snapAfter}`)
        if (snapBefore !== snapAfter) {
          erros.push('O CSV foi alterado pela reexecução (geração não determinística).')
        } else {
          console.log('    ✓ Resultado idêntico byte a byte: geração determinística confirmada.')
        }
      }
    }
  }

  return { erros, rows, pathsOk, hashesOk, idsUnicos: seenIds.size, categoryCounts }
}

// Execução direta: `node scripts/verify_manifest.js [--replay]`
// O guard abaixo evita side effects quando o módulo é apenas importado pelo pipeline.
const invokedDirectly = process.argv[1] && process.argv[1].includes('verify_manifest')
if (invokedDirectly) {
  const result = await verifyManifest({ replay: process.argv.includes('--replay') })
  if (result.erros.length > 0) {
    for (const e of result.erros) console.error('  ✗ ' + e)
    process.exit(1)
  }
  console.log('\n✓ ASSETS-01: VERIFICAÇÃO DO MANIFESTO CONCLUÍDA SEM ERROS.')
}
