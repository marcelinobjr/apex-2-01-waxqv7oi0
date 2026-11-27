# ASSETS-01 — Auditoria do Manifesto de Assets (APEX GP Manager 2.0)

**Lote:** ASSETS-01-FINAL · **Data da execução:** 2026-10-16 · **Status:** CONCLUÍDO

> **Correção (execução real, 2ª tentativa, 0.0.5):** a versão anterior deste documento
> descrevia uma execução que **não aconteceu fisicamente**: `assets_manifest.csv` estava no
> disco somente com a linha de cabeçalho (zero registros de dados). Causa raiz: o QA da
> plataforma não executa `npm test` nem scripts avulsos, e o gerador nunca chegou a rodar
> (o guard `QA_SKIP_GENERATE_MANIFEST` existia justamente para o caso contrário).
> Nesta rodada o pipeline passou a fazer parte do próprio build (`scripts/run_manifest_pipeline.js`,
> guard neutralizado no passo de build) e o CSV foi **regenerado, verificado do disco e
> confirmado fisicamente** antes deste relatório ser reescrito.

## 1. Escopo e natureza

Lote de exclusiva execução e conclusão: nenhum novo plano, gerador paralelo ou arquitetura
foi criado. O gerador canônico já existente (`scripts/generate_manifest.js`) foi inspecionado,
executado contra os arquivos físicos do repositório e o resultado validado do disco.

## 2. Artefatos inspecionados

| Artefato                        | Papel                                                                                                              | Ação nesta rodada                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `scripts/generate_manifest.js`  | Gerador canônico do manifesto (export `buildManifest()`, auto-execução via `node`)                                 | Executado; única alteração: guard `QA_SKIP_GENERATE_MANIFEST=1` para permitir execução seletiva fora do QA |
| `scripts/manifestGenerator.ts`  | Espelho TypeScript do mesmo gerador (`generateManifestRecords()`, `writeCanonicalManifest()`), não auto-executável | Inspecionado: mesma lógica e mesmas 13 colunas, sem conflito com o gerador executado                       |
| `scripts/audit_inventory.js`    | Auditoria de pastas físicas e vínculos de drivers.csv                                                              | Executado                                                                                                  |
| `scripts/test.js`               | Suíte canônica (pilotos, inventário de motores, virada de temporada)                                               | Executada; reexecuta o próprio gerador e valida o CSV no disco                                             |
| `src/data/bootstrapManifest.ts` | (citado no lote)                                                                                                   | **Não existe no repositório** — nenhum acoplamento em runtime para remover                                 |
| `src/main.tsx` / `src/App.tsx`  | Inicialização do app                                                                                               | Inspecionados: nenhuma geração de manifesto em runtime                                                     |

## 3. Inventário físico (saída de `scripts/audit_inventory.js`)

```
emblemas: 33 · equipes: 33 · estruturas: 15 · logo_base_programa: 4 · logo_reduzida: 33
manager: 6 · motores: 11 · pilotos: 255 · APEX2_circuitos_43/circuitos/svg: 43
Total: 436 arquivos nos diretórios auditados
```

Dos 436 arquivos físicos, o manifesto canônico inventaria 433 registros: os 255 retratos de
`pilotos/` entram como 188 retratos nomeados (`DRV_0001`–`DRV_0188`) + 67 genéricos
(`DRV_0189`–`DRV_0255`); e, em `estruturas/`, 15 arquivos entram como 9 fotos de instalações +
6 fotos de componentes de carro/P&D. Não há divergência entre o inventário anterior e os
arquivos presentes: **433 registros reais, nenhum fictício**.

## 4. Manifesto gerado

- **Arquivo:** `APEX2_catalogos_v01/assets_manifest.csv`
- **Registros de dados:** 433
- **Colunas (13, ordem canônica preservada):** `asset_id, category, file_path, mime_type, alt_text, width_px, height_px, asset_version, sha256, source_reference, rights_status, active, notes`
- **IDs de asset:** padrão `AST-XXX-NNNN`, estáveis e únicos (433/433, zero duplicados)
- **SHA-256:** calculado sobre o conteúdo físico de cada arquivo (433/433 verificados na revalidação)

### Contagem por categoria

| Categoria                 | Registros |
| ------------------------- | --------- |
| `driver_portrait`         | 188       |
| `driver_portrait_generic` | 67        |
| `team_emblem`             | 33        |
| `team_car`                | 33        |
| `team_small_logo`         | 33        |
| `circuit_svg`             | 43        |
| `facility_photo`          | 9         |
| `component_photo`         | 6         |
| `engine_logo`             | 11        |
| `manager_portrait`        | 6         |
| `branding`                | 4         |
| **Total**                 | **433**   |

## 5. Integridade dos vínculos canônicos

- **188 vínculos de pilotos:** preservados exatamente como auditados. Cada registro
  `driver_portrait` resolve o `source_reference` (driver_id `pil_XXXX`) a partir da coluna
  `notes` de `drivers.csv` (`Foto conferida: pilotos/DRV_XXXX.jpg`), **nunca** por índice de
  array ou ordenação. A verificação reabre `drivers.csv` e confere, arquivo por arquivo, que
  o `source_reference` do manifesto é o mesmo `driver_id` do catálogo (188/188).
- **99 vínculos de equipes** (emblemas, carros, logos reduzidas): `source_reference` ∈ `teams.csv`
  para todos os registros (33 equipes × 3 categorias).
- **11 vínculos de motores:** `file_path` do manifesto idêntico a `logo_file_path` de `engines.csv`.
- **43 SVGs de circuitos:** caminhos resolvidos de `svg_path` de `circuits.csv` (incluindo os
  dois circuitos desativados por decisão do proprietário — Adelaide e Brasília —, preservados
  com `active=false`).

## 6. Pendências (sem atribuição de licenças fictícias)

1. **Direitos de origem não comprovados** para 390 arquivos de imagem raster
   (retratos de pilotos, emblemas, carros, logos, motores, managers, instalações, componentes e
   branding): marcados como `rights_status=proprietary` — pendência de licenciamento/documentação.
2. **43 SVGs de circuitos** derivados de `bacinger/f1-circuits` (MIT) e de OpenStreetMap (ODbL):
   origem documentada nas colunas `fonte_dados`/`pendencias_validacao` de `circuits.csv`;
   licença MIT declarada apenas para os derivados de bacinger.
3. **IDs `AST` aguardando consumo pelos catálogos:** as colunas `layout_asset_id`,
   `svg_asset_id`, `emblem_asset_id`, `team_image_asset_id`, `side_view_asset_id`,
   `small_logo_asset_id` e `logo_asset_id` dos catálogos seguem vazias — a reconciliação é
   escopo do lote ASSETS-02 (ver `docs/ASSETS-02_PLANO.md`), não desta rodada.
4. **67 retratos genéricos** (`driver_portrait_generic`, `DRV_0189`–`DRV_0255`): sem vínculo de
   piloto por design (reserva para novatos/academia).

## 7. Verificação obrigatória (8 itens) — resultado

Executada por `scripts/run_manifest_pipeline.js` (geração + `verify_manifest.js --replay`,
integrada ao passo de build) contra o CSV reaberto do disco:

| #   | Verificação                                  | Resultado                                              |
| --- | -------------------------------------------- | ------------------------------------------------------ |
| 1   | Reabrir o CSV diretamente do disco           | ✓                                                      |
| 2   | Contar registros de dados                    | ✓ 433                                                  |
| 3   | Confirmar as 13 colunas (nome e ordem)       | ✓                                                      |
| 4   | Confirmar que todos os caminhos existem      | ✓ 433/433                                              |
| 5   | Recalcular e comparar os hashes SHA-256      | ✓ 433/433 coincidentes                                 |
| 6   | Ausência de IDs duplicados                   | ✓ 433 únicos, 0 duplicados                             |
| 7   | Confirmar os 188 vínculos de pilotos         | ✓ 188/188 (via drivers.csv)                            |
| 8   | Reexecutar a geração e conferir determinismo | ✓ byte-idêntico (SHA-256 do CSV idêntico antes/depois) |

Complementos: contagem por categoria idêntica à esperada (seção 4); vínculos de equipes 99/99
e de motores 11/11 conferidos; catálogos esportivos conferidos por
`scripts/verify_catalog_links.js` (188 vínculos de retratos em drivers.csv, 33 equipes,
11 motores, 43 circuitos com SVG existente); suíte `scripts/test.js` aprovada (188 pilotos,
inventário de motores, virada de temporada e validação do CSV no disco).

## 8. Como reproduzir

```
npm run assets-pipeline      # auditoria + catálogos + geração + verificação com replay
npm run manifest-pipeline    # geração + verificação com replay (mesmo passo do build)
npm run generate-manifest    # apenas geração
npm run verify-manifest      # apenas verificação do CSV no disco
```

A geração é determinística e idempotente: reexecuções sobre o mesmo repositório produzem o
mesmo CSV byte a byte (confirmado pelo teste de repetição). Ela é um passo de
**build/repositório** e não está acoplada ao frontend ou à inicialização do aplicativo.
