#!/usr/bin/env bash
# scripts/assets_pipeline.sh — ASSETS-01-FINAL
# Executa a auditoria, confere os catálogos, gera o manifesto canônico e valida
# o CSV gravado em disco, incluindo o teste de repetição (determinismo).
# É um script de BUILD/REPOSITÓRIO: não faz parte do app (frontend) e nunca
# roda na inicialização do aplicativo.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== ASSETS-01: pipeline de execução =="
node scripts/audit_inventory.js
node scripts/verify_catalog_links.js
node scripts/generate_manifest.js
node scripts/verify_manifest.js --replay
echo "== ASSETS-01: pipeline concluído =="
