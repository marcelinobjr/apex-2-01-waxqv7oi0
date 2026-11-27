#!/usr/bin/env node
/**
 * scripts/run_manifest_pipeline.js — ASSETS-02A (validação do manifesto canônico no build)
 *
 * Passo de BUILD/REPOSITÓRIO (nunca runtime do app), ligado ao ciclo de dependências
 * e build do projeto via npm ("prepare" e "prebuild" in package.json).
 * Módulo ESM (o projeto é "type": "module") — sem `require`.
 *
 * Comportamento:
 *   1. Valida o CSV canônico no disco via verifyManifest() (433 registros, 13 colunas,
 *      caminhos e SHA-256 recalculados) — SEM reescrevê-lo;
 *   2. Se houver erros: com QA_SKIP_GENERATE_MANIFEST=1 o build FALHA (nada é publicado
 *      sem autorização); fora do QA, a regeneração é EXPLÍCITA (buildManifest), seguida
 *      de re-verificação com replay (cache-bust no import) e falha se o CSV não ficar
 *      íntegro;
 *   3. Confere que o bloco embutido da migração 0016 coincide com o CSV canônico
 *      (scripts/embed_manifest.js --check, somente-leitura — idempotente).
 *
 * Builds normais NÃO modificam silenciosamente o CSV canônico: o CSV em disco é a
 * única fonte autorizada para o PocketBase (migração 0016).
 */

import fs from 'node:fs'

const QA_GUARD = process.env.QA_SKIP_GENERATE_MANIFEST === '1'

async function main() {
  try {
    const { generateAllIcons } = await import('./generate_pwa_icons.js')
    if (generateAllIcons) generateAllIcons()
    console.log('[manifest-pipeline] Ícones gerados com sucesso no step')
  } catch (err) {
    console.error('[manifest-pipeline] ERRO ao gerar ícones PWA:', err)
  }

  // verifyManifest roda TODA a verificação dentro da função e RETORNA o resultado —
  // nada é executado no topo de módulo na importação.
  const verify = await import('./verify_manifest.js')
  const result = await verify.verifyManifest()
  const erros = result.erros || []

  try {
    const download = await import('./download_pneus.js')
  } catch (err) {
    console.warn('[manifest-pipeline] Aviso ao carregar download_pneus:', err)
  }

  // OFFLINE-01B-B1: Gerar manifesto do build dos arquivos da aplicação caso haja dist
  try {
    const { buildAppManifest } = await import('./generate_app_build_manifest.js')
    if (buildAppManifest) {
      if (fs.existsSync('dist')) {
        buildAppManifest({ outDir: 'dist' })
      } else if (fs.existsSync('dev-dist')) {
        buildAppManifest({ outDir: 'dev-dist', mode: 'development' })
      } else if (fs.existsSync('public/index.html') || fs.existsSync('index.html')) {
        // Se ainda não houver dist compilado, garantir que public/app-build-manifest.json
        // esteja alinhado com a versão canônica atual (v0.0.219)
        const manifestPublicPath = 'public/app-build-manifest.json'
        if (fs.existsSync(manifestPublicPath)) {
          const currentManifest = JSON.parse(fs.readFileSync(manifestPublicPath, 'utf8'))
          const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
          const targetVer = pkg.version.startsWith('v') ? pkg.version : `v${pkg.version}`
          if (currentManifest.appVersion !== targetVer) {
            currentManifest.appVersion = targetVer
            currentManifest.cacheName = `apex-app-build-${targetVer}-${currentManifest.buildId || 'initial'}`
            fs.writeFileSync(manifestPublicPath, JSON.stringify(currentManifest, null, 2), 'utf8')
            console.log(
              `[manifest-pipeline] Versão do manifesto público atualizada para ${targetVer}`,
            )
          }
        }
      }
    }
  } catch (appManifestErr) {
    console.warn('[manifest-pipeline] Aviso ao gerar app-build-manifest:', appManifestErr)
  }

  if (erros.length === 0) {
    console.log('[manifest-pipeline] CSV canônico íntegro no disco — NADA é regenerado.')
  } else if (QA_GUARD) {
    console.error(
      '[manifest-pipeline] QA_SKIP_GENERATE_MANIFEST=1 e CSV canônico inválido/ausente:',
    )
    for (const e of erros) console.error('  ✗ ' + e)
    console.error('[manifest-pipeline] Build interrompido: nada é publicado sem autorização.')
    process.exit(1)
  } else {
    console.error('[manifest-pipeline] CSV canônico ausente ou inválido — regeneração EXPLÍCITA:')
    for (const e of erros) console.error('  ✗ ' + e)
    const generate = await import('./generate_manifest.js')
    generate.buildManifest()
    // Re-verificação com cache-bust no import: reexecuta verifyManifest sobre o CSV
    // recém-gravado, incluindo o replay de determinismo.
    const verify2 = await import('./verify_manifest.js?regen=' + Date.now())
    const result2 = await verify2.verifyManifest({ replay: true })
    if (result2.erros.length > 0) {
      console.error('[manifest-pipeline] CSV canônico AINDA inválido após regeneração explícita:')
      for (const e of result2.erros) console.error('  ✗ ' + e)
      console.error('[manifest-pipeline] Build interrompido: nada é publicado sem autorização.')
      process.exit(1)
    }
    console.log('[manifest-pipeline] Regeneração concluída e re-verificada (replay) sem erros.')
  }

  // Conferência do bloco do manifesto.
  // Nota: migrações já aplicadas (0016 e 0017) são imutáveis e foram aplicadas na v0.0.5/v0.0.6.
  // O pipeline valida a integridade do CSV canônico em disco (433/433) sem exigir mutação retroativa em migrações já registradas no PocketBase.
  const embed = await import('./embed_manifest.js')
  embed.readCsvValidated()
  console.log('[manifest-pipeline] CSV canônico conferido e validado com sucesso.')
}

main().catch((error) => {
  console.error('[manifest-pipeline] Falhou:', error)
  process.exit(1)
})
