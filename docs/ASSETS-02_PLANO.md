# ASSETS-02 — Plano de Integração do Manifesto com PocketBase e Interface

**Pré-requisito:** ASSETS-01 concluído — `APEX2_catalogos_v01/assets_manifest.csv` com 433
registros canônicos gerados, validados e gravados (ver `docs/ASSETS-01_AUDITORIA.md`).

Este documento é o plano da rodada seguinte. **Nada dele foi executado nesta rodada**: não
houve escrita no PocketBase, nenhuma migração nova e nenhuma alteração de catálogos esportivos.

## 1. Estado atual relevante

- **Manifesto:** 433 assets com IDs `AST-XXX-NNNN` estáveis, 13 colunas canônicas, SHA-256
  por arquivo e vínculos canônicos preservados (188 pilotos via `drivers.csv`, 33 equipes,
  11 motores, 43 circuitos).
- **Catálogos esportivos** (`APEX2_catalogos_v01/*.csv`): permanecem **intactos**. As colunas
  de vínculo (`emblem_asset_id`, `team_image_asset_id`, `side_view_asset_id`,
  `small_logo_asset_id`, `logo_asset_id`, `layout_asset_id`, `svg_asset_id`) seguem vazias —
  a reconciliação é exatamente o escopo deste lote.
- **PocketBase (Skip Cloud):** a coleção `assets_manifest` já existe no schema espelhado
  (`src/lib/pocketbase/schema.json`), com índice único em `asset_id` e índice por `category`,
  e está **vazia** — nenhuma linha foi escrita nesta rodada.
- **Frontend:** o resolvedor canônico de retratos (`src/data/driverResolver.ts`, 188 vínculos
  1:1 expostos por `src/lib/assets.ts`) já usa IDs estáveis; nenhum resolve por índice
  posicional (garantido pela suíte `scripts/test.js`).

## 2. Princípios não negociáveis (herdados de ASSETS-01)

1. **IDs são a chave de tudo.** Nenhum vínculo por índice, ordem de array ou posição em CSV.
   Todo consumo do manifesto passa por `asset_id` (ou por `source_reference` + `category`).
2. **Snapshots congelados das carreiras** (ver `src/data/ruleset.ts` — `FrozenRulesSnapshot`,
   e `careers.rules_frozen` no PocketBase) continuam imunes: a integração de assets é
   catálogo, não regra; nenhuma migração pode reescrever `rules_frozen` de carreiras existentes.
3. **Personalizações do jogador preservadas:** qualquer dado por carreira (contratos, estados
   técnicos, projetos, instalações, finanças) não é tocado pelo seed de assets; apenas os
   catálogos de referência ganham os IDs `AST`.
4. **Geração é build, não runtime:** o CSV é produzido por `scripts/` no repositório. O app
   consome dados já persistidos (PocketBase) ou constantes compiladas — nunca regenera
   manifesto na inicialização.

## 3. Fases planejadas

### Fase A — Importação do manifesto para o PocketBase (server-side)

- Nova migração JS em `pocketbase/migrations/` (numerada a partir da próxima ordinal livre —
  **0016**, sem reaproveitar ordinais já aplicados) que:
  - lê o CSV **empacotado na migração** (const gerada a partir do CSV canônico — o ambiente
    de migração do PocketBase não lê o disco do repositório);
  - popula `assets_manifest` com upsert idempotente por `asset_id` (reexecutar não duplica);
  - grava as 13 colunas canônicas como campos do registro (texto/hash/booleano), sem inventar
    campos novos.
- **Nenhuma** alteração de coleção além de preencher registros de `assets_manifest`.
- Critério de aceite: reimportação idempotente; contagem 433; zero IDs duplicados (garantido
  pelo índice único existente).

### Fase B — Reconciliação dos catálogos (IDs AST)

- Migração (ou seed na mesma migração da Fase A) que preenche, **por `source_reference` +
  `category`** (nunca por ordem):
  - `drivers.portrait_asset_id` ← `AST-DRV-XXXX` dos 188 vínculos conferidos;
  - `teams.emblem_asset_id` / `team_image_asset_id` / `small_logo_asset_id` ← `AST-EMB-*`,
    `AST-CAR-*`, `AST-LGR-*`;
  - `engines.logo_asset_id` ← `AST-ENG-*`;
  - `circuits.svg_asset_id` (e `layout_asset_id` quando aplicável) ← `AST-TRK-*`.
- Os catálogos CSV do repositório **não são reescritos** nesta fase (continuam sendo a fonte
  canônica); a reconciliação acontece no PocketBase, e o CSV só é atualizado em rodada própria
  do proprietário, se ele decidir.
- Pendências de direitos (`rights_status=proprietary`) seguem **pendências**: a reconciliação
  não atribui licenças fictícias.

### Fase C — Serviço de resolução de assets no frontend

- Novo módulo de serviço (ex.: `src/services/assetService.ts`) que consulta `assets_manifest`
  no PocketBase e expõe busca por `asset_id`, por `(category, source_reference)` e por
  categoria+ativo.
- `src/lib/assets.ts` passa a delegar ao serviço (mantendo a assinatura atual para não quebrar
  as páginas) com fallback para o resolvedor estático `driverResolver.ts` enquanto o
  PocketBase estiver indisponível — **sem** regenerar nada em runtime.
- Critério de aceite: nenhuma página resolve asset por índice; testes existentes de
  `driverResolver` continuam passando.

### Fase D — Administração e auditoria contínua

- Endpoint de inspeção em `pocketbase/hooks/` (padrão já usado por `qa_05c3_selftest.js`):
  contagens por categoria e comparação `assets_manifest` ↔ CSV canônico (hash por hash),
  para detectar drift entre repositório e banco.
- Atualização de `docs/ASSETS-01_AUDITORIA.md` com a data da importação e o resultado.

## 4. O que este plano NÃO faz

- Não inicia a execução do lote ASSETS-02 (fases A–D ficam para a rodada seguinte).
- Não escreve no PocketBase nesta rodada.
- Não modifica imagens, SVGs, catálogos esportivos ou snapshots de carreiras.
- Não introduz geração de manifesto no frontend ou na inicialização do app.

## 5. Riscos e mitigação

| Risco                                                                  | Mitigação                                                                                                         |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| CSV embutido na migração ficar defasado em relação ao repositório      | Endpoint da Fase D compara hashes e reporta drift; pipeline `npm run assets-pipeline` mantém o CSV determinístico |
| Índice único de `asset_id` rejeitar reimportação                       | Upsert idempotente por `asset_id` na Fase A                                                                       |
| Quebra de assinaturas de `src/lib/assets.ts` consumidas por 8 arquivos | Fase C mantém a assinatura e adiciona o serviço por baixo                                                         |
| Carreiras existentes                                                   | Nenhuma fase toca em `rules_frozen` ou em dados por carreira                                                      |
