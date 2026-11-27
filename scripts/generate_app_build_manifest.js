#!/usr/bin/env node
/**
 * scripts/generate_app_build_manifest.js — OFFLINE-01B-B1
 *
 * Gera o manifesto de arquivos reais gerados pelo build do Vite:
 * - HTML de entrada (index.html)
 * - Contingência autocontida (offline.html)
 * - Bundles JS (entry + chunks dinâmicos transitivos de todas as rotas)
 * - Folhas de estilo CSS
 * - Assets estáticos indispensáveis referenciados (ícones PWA, favicon, logos essenciais)
 *
 * O manifesto inclui:
 * - Versão canônica da aplicação (do package.json / src/config/version.ts)
 * - Identificador único de build derivado dos hashes de conteúdo
 * - Nome do cache para isolamento no Cache Storage
 * - URLs, tamanhos, hashes SHA-256 e MIME types esperados
 * - Indicador de obrigatoriedade
 *
 * Exclui:
 * - Source maps (.map)
 * - Arquivos de desenvolvimento / temporários
 * - Segredos, APIs, dados privados da carreira e o catálogo remoto de 433 assets
 */

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

function getExpectedMime(filePath) {
  const ext = path.extname(filePath).toLowerCase()
  switch (ext) {
    case '.html':
      return 'text/html'
    case '.js':
    case '.mjs':
      return 'text/javascript'
    case '.css':
      return 'text/css'
    case '.svg':
      return 'image/svg+xml'
    case '.png':
      return 'image/png'
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.json':
      return 'application/json'
    case '.webmanifest':
      return 'application/manifest+json'
    case '.woff2':
      return 'font/woff2'
    case '.woff':
      return 'font/woff'
    case '.ico':
      return 'image/x-icon'
    default:
      return 'application/octet-stream'
  }
}

export function buildAppManifest(options = {}) {
  const rootDir = process.cwd()
  const mode =
    options.mode ||
    (process.argv.includes('--mode')
      ? process.argv[process.argv.indexOf('--mode') + 1]
      : 'production')
  const outDirName = options.outDir || (mode === 'development' ? 'dev-dist' : 'dist')
  const outDir = path.resolve(rootDir, outDirName)

  if (!fs.existsSync(outDir)) {
    console.warn(
      `[build-manifest] Diretório de build ${outDirName} não existe. Execute o build antes.`,
    )
    return null
  }

  // Obter versão canônica de package.json e src/config/version.ts
  let appVersion = 'v0.0.219'
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(rootDir, 'package.json'), 'utf8'))
    if (pkg.version) {
      appVersion = pkg.version.startsWith('v') ? pkg.version : `v${pkg.version}`
    }
  } catch (err) {
    console.warn('[build-manifest] Erro ao ler package.json:', err)
  }

  // Conferência estrita com src/config/version.ts se existir
  try {
    const versionTsPath = path.resolve(rootDir, 'src/config/version.ts')
    if (fs.existsSync(versionTsPath)) {
      const versionTsContent = fs.readFileSync(versionTsPath, 'utf8')
      const match = versionTsContent.match(/APP_CANONICAL_VERSION\s*=\s*['"]([^'"]+)['"]/)
      if (match && match[1]) {
        const canonicalFromTs = match[1].startsWith('v') ? match[1] : `v${match[1]}`
        if (canonicalFromTs !== appVersion) {
          console.warn(
            `[build-manifest] Alerta: package.json (${appVersion}) difere de src/config/version.ts (${canonicalFromTs}). Utilizando versão do package.json: ${appVersion}`,
          )
        }
      }
    }
  } catch (err) {
    console.warn('[build-manifest] Erro ao verificar src/config/version.ts:', err)
  }

  const entries = []

  function scanDir(dir, baseRel = '') {
    const items = fs.readdirSync(dir, { withFileTypes: true })
    for (const item of items) {
      const relPath = baseRel ? `${baseRel}/${item.name}` : item.name
      const fullPath = path.join(dir, item.name)

      if (item.isDirectory()) {
        scanDir(fullPath, relPath)
      } else if (item.isFile()) {
        // Excluir source maps
        if (item.name.endsWith('.map')) continue
        // Excluir arquivos ocultos
        if (item.name.startsWith('.')) continue
        // Não auto-incluir manifestos existentes
        if (item.name === 'app-build-manifest.json' || item.name === 'build-manifest.json') continue
        // Excluir catálogos externos brutos
        if (relPath.startsWith('APEX2_') || relPath.startsWith('pilotos/')) continue

        const buf = fs.readFileSync(fullPath)
        const sizeBytes = buf.length
        const sha256 = crypto.createHash('sha256').update(buf).digest('hex')
        const url = `/${relPath.replace(/\\/g, '/')}`
        const mime = getExpectedMime(item.name)

        let category = 'asset'
        if (item.name === 'index.html') {
          category = 'html'
        } else if (item.name === 'offline.html') {
          category = 'contingency'
        } else if (item.name.endsWith('.js') || item.name.endsWith('.mjs')) {
          if (item.name.startsWith('index-') || item.name.startsWith('index.')) {
            category = 'js-entry'
          } else {
            category = 'js-chunk'
          }
        } else if (item.name.endsWith('.css')) {
          category = 'css'
        }

        // Itens estruturais do aplicativo são obrigatórios para a casca
        const required =
          category === 'html' ||
          category === 'contingency' ||
          category === 'js-entry' ||
          category === 'js-chunk' ||
          category === 'css' ||
          item.name === 'manifest.webmanifest' ||
          item.name === 'favicon.ico'

        entries.push({
          url,
          category,
          sizeBytes,
          sha256,
          expectedMimeType: mime,
          required,
        })
      }
    }
  }

  scanDir(outDir)

  // Ordenação determinística
  entries.sort((a, b) => a.url.localeCompare(b.url))

  // Hash único do build combinando caminhos, SHAs e tamanhos de todos os arquivos
  const buildHasher = crypto.createHash('sha256')
  let totalSizeBytes = 0
  for (const entry of entries) {
    buildHasher.update(`${entry.url}:${entry.sha256}:${entry.sizeBytes}`)
    totalSizeBytes += entry.sizeBytes
  }
  const buildId = buildHasher.digest('hex').substring(0, 16)
  const cacheName = `apex-app-build-${appVersion}-${buildId}`

  const manifest = {
    manifestType: 'apex-build-manifest',
    appVersion,
    buildId,
    cacheName,
    generatedAt: new Date().toISOString(),
    buildMode: mode,
    totalFiles: entries.length,
    totalSizeBytes,
    files: entries,
  }

  const manifestContent = JSON.stringify(manifest, null, 2)
  const destPath = path.join(outDir, 'app-build-manifest.json')
  fs.writeFileSync(destPath, manifestContent, 'utf8')

  // Também salvar em public/app-build-manifest.json para disponibilidade em ambiente de dev/preview
  // apenas se a cópia for de produção ou atualizada
  const publicDest = path.resolve(rootDir, 'public/app-build-manifest.json')
  fs.writeFileSync(publicDest, manifestContent, 'utf8')

  console.log(
    `[build-manifest] Manifesto gerado com sucesso: ${entries.length} arquivos, ${(totalSizeBytes / 1024 / 1024).toFixed(2)} MB, buildId=${buildId}, cacheName=${cacheName}`,
  )

  return manifest
}

// Execução direta
const isMain = process.argv[1] && process.argv[1].endsWith('generate_app_build_manifest.js')
if (isMain) {
  buildAppManifest()
}
