# APEX GP Manager 2.0 — Etapa D: Inventário dos Componentes Esportivos (APEX-REDESIGN-00 — documental)

> Status: **concluída — EXCLUSIVAMENTE DOCUMENTAL** · Data: 2026-11-28
> **Nenhum arquivo listado aqui foi modificado nesta etapa.** Este inventário registra
> o que JÁ EXISTE e será REUTILIZADO (adaptado visualmente 1:1) nos grupos de páginas
> futuros do redesign, a partir do APEX-REDESIGN-01. O motor esportivo/financeiro, as
> regras, a persistência e o PocketBase permanecem intocados.

Fonte das evidências: `docs/redesign/etapa-a-auditoria.md` (PARTE 2 — classificação
CRIAR/ADAPTAR/PRESERVAR) + leitura da árvore atual de `src/`. Nenhuma auditoria nova
foi executada.

---

## 1. Como ler este inventário

Cada item lista: componente/arquivo existente → onde vive → papel no jogo → estratégia
de adaptação visual no grupo futuro correspondente. A adaptação é sempre **1:1**: o
mesmo dado, o mesmo contrato de props e o mesmo comportamento; muda apenas a
apresentação (tokens `--ds-*`, componentes `src/components/ds/`). Nenhuma lógica
esportiva é reescrita — os componentes continuam recebendo dados dos services atuais.

## 2. Identificação de equipes e pilotos

| Item existente                                                 | Local                               | Papel / adaptação futura (1:1)                                                                           |
| -------------------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `driverResolver.ts` (`getDriverPortrait`)                      | `src/data/`                         | Retrato canônico por piloto — PRESERVAR; telas novas passam a exibi-lo dentro de `DsCard`/`AttributeBar` |
| `assetsResolver.ts` (`resolveTeamEmblem`, `resolveTeamCar`, …) | `src/services/`                     | Emblema/carro/circuito canônicos — PRESERVAR; consumido direto nas telas redesenhadas                    |
| `canonicalNameResolver.ts`                                     | `src/services/`                     | Nomes canônicos de equipes/pilotos — PRESERVAR; apenas tipografia (font-display, tracking) muda          |
| `driversData.ts` (catálogo, 2.105 linhas)                      | `src/data/`                         | Catálogo de pilotos — PRESERVAR; cards de identidade usam `MetricCard`/`StatusBadge`                     |
| `DriverTechnicalCard.tsx` (790 linhas)                         | `src/components/career/`            | Ficha técnica do piloto — ADAPTAR visual (attributos → `AttributeBar`, cabeçalho → `PageHeader`)         |
| `TeamTechnicalCard.tsx` (985 linhas)                           | `src/components/career/`            | Ficha técnica da equipe — ADAPTAR visual, mesmos dados                                                   |
| `RookieQuotaTrackerCard.tsx`                                   | `src/components/career/`            | Acompanhamento de cota de rookies — ADAPTAR visual                                                       |
| `GridLineupControls.tsx` / `lineupResolver.ts`                 | `src/components/career/` / services | Controles de lineup — ADAPTAR (controles → `DsButton`/`FilterBar`), resolver intocado                    |

## 3. Retratos e emblemas

| Item existente                                                          | Local                   | Papel / adaptação futura (1:1)                                                             |
| ----------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------ |
| `generatedDriverPortraitsService.ts`                                    | `src/services/`         | Geração/atribuição de retratos de rookies — PRESERVAR (motor); visual via `<img>` canônico |
| `rookiePortraitsTests.ts` / `rookieGenerationAuditTests.ts`             | `src/data/`             | Suítes de retratos — gate das telas que as exibirem                                        |
| Sprite de emblemas + `BRAND_ASSETS` (`brandAssets.ts`, `lib/assets.ts`) | `src/data/`, `src/lib/` | Logotipo APEX e marcas — PRESERVAR; já usado na galeria demo                               |

## 4. Classificações (standings)

| Item existente                                                       | Local        | Papel / adaptação futura (1:1)                                                                                   |
| -------------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------- |
| `SeasonPage.tsx` (tabelas de classificação)                          | `src/pages/` | Classificação de pilotos/construtores — ADAPTAR: tabela → `DsDataTable` (align right em números, `tabular-nums`) |
| `SeasonRadarPage.tsx`                                                | `src/pages/` | Radar da temporada — ADAPTAR visual                                                                              |
| `OfficialResultPage.tsx`                                             | `src/pages/` | Resultado oficial — ADAPTAR (resultado preservado pelo `resultAuthorityService.ts`)                              |
| `isolatedStandingsAccumTests.ts` / `isolatedResultAuthorityTests.ts` | `src/data/`  | Gate obrigatório de qualquer tela que exiba classificação/resultados                                             |

## 5. Pneus

| Item existente                                                                                                                           | Local                                   | Papel / adaptação futura (1:1)                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------- |
| Cores canônicas de pneu (`SPORT_COLOR.tyre` em `tokens.ts` / `sportColors.ts`)                                                           | `src/design-system/`                    | Soft/Médio/Hard/Inter/Wet — já centralizadas na Etapa B; telas passam a consumir o token |
| `TyreBoxTests` / `TyrePitSelectionTests` / `TyreSyncTests` / `StartingTyreIdTests` (services `*tyre*`)                                   | `src/data/`, `src/services/`            | Motor de pneus — PRESERVAR; apenas os chips visuais trocam de cor hardcoded por token    |
| Seleção de pneu nas páginas de treino/quali/corrida (`FreePracticeSessionPage`, `Qualifying*SessionPage`, `RaceGridView`/`RaceLivePage`) | `src/components/weekend/`, `src/pages/` | Seletor de composto — ADAPTAR visual mantendo os mesmos handlers                         |

## 6. Bandeiras e setores

| Item existente                                                          | Local                | Papel / adaptação futura (1:1)                                                 |
| ----------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------ |
| Cores de bandeiras/setores (`SPORT_COLOR.flags`, `.sectors`)            | `src/design-system/` | Verde/amarela/vermelha/laranja/azul/xadrez + S1–S3 — tokens prontos da Etapa B |
| `raceIncidentModel.ts` / `raceCommandService.ts` / `overtakeService.ts` | `src/services/`      | Emissão de bandeiras/eventos — PRESERVAR; badges passam a usar `StatusBadge`   |
| Race Control (suítes `isolatedRaceControl01*Tests.ts`)                  | `src/data/`          | Gate das telas de Race Control                                                 |

## 7. Telemetria e mapa ao vivo

| Item existente                                                  | Local                                | Papel / adaptação futura (1:1)                                                       |
| --------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------ |
| `CircuitLiveMap.tsx` (540 linhas)                               | `src/components/`                    | Mapa SVG do circuito com posições ao vivo — ADAPTAR (paleta/tooltip), motor intocado |
| `LiveStrategyPanel.tsx`                                         | `src/components/race/`               | Painel de estratégia ao vivo — ADAPTAR visual                                        |
| `RaceLivePage.tsx` (5.976 linhas) + `RaceLiveErrorBoundary.tsx` | `src/pages/`, `src/components/race/` | Tela de corrida ao vivo — ADAPTAR POR BLOCOS; boundary PRESERVADO                    |
| `lapTimeFormat.ts`                                              | `src/services/`                      | Formatação de tempos — PRESERVAR (usar `tabular-nums` na exibição)                   |

## 8. Stints e estratégia

| Item existente                                        | Local                     | Papel / adaptação futura (1:1)                                               |
| ----------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------- |
| `StintEngineeringAnalysisPanel.tsx` (758 linhas)      | `src/components/weekend/` | Análise de stints — ADAPTAR visual (barras → `AttributeBar`/`DsProgressBar`) |
| `StrategyEditorPanel.tsx` / `useStrategyEditor.ts`    | `src/components/weekend/` | Editor de estratégia — ADAPTAR visual, hook intocado                         |
| `RaceStrategyConfigurator.tsx` (1.443 linhas)         | `src/components/`         | Configurador de estratégia — ADAPTAR por blocos                              |
| `InteractivePitStopModal.tsx` (679 linhas)            | `src/components/`         | Pit stop interativo — ADAPTAR para `DsModal`/`DsDrawer`                      |
| `raceStrategyService.ts` / `raceInteractiveEngine.ts` | `src/services/`           | Motor — PRESERVAR                                                            |

## 9. Grid de largada e apresentação

| Item existente                                   | Local                     | Papel / adaptação futura (1:1)                                            |
| ------------------------------------------------ | ------------------------- | ------------------------------------------------------------------------- |
| `RaceGridView.tsx` / `GridPresentationView.tsx`  | `src/components/weekend/` | Grid de largada — ADAPTAR visual (grid visual via `gridVisualAdapter.ts`) |
| `OfficialGridPage.tsx`                           | `src/pages/`              | Grid oficial — ADAPTAR                                                    |
| `RaceGridHomologatedPanel.tsx`                   | `src/components/weekend/` | Homologação do grid — PRESERVAR comportamento, adaptar wrapper            |
| `GridLineupControls.tsx`                         | `src/components/career/`  | Controles de edição do grid — ADAPTAR                                     |
| `test:grid-visual` (`run_grid_visual_suite.mjs`) | `scripts/` (npm)          | Gate obrigatório de qualquer mudança visual no grid                       |

## 10. Esteira de sessões (session tape / fim de semana)

| Item existente                                                     | Local                     | Papel / adaptação futura (1:1)                                                                                                     |
| ------------------------------------------------------------------ | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `WeekendHubPage.tsx` (1.358 linhas)                                | `src/pages/`              | Hub do fim de semana (esteira de sessões) — ADAPTAR visual                                                                         |
| `GrandPrixModal.tsx` / `WeekendSimulationModal.tsx`                | `src/components/`         | Modais do GP/simulação — ADAPTAR para `DsModal`                                                                                    |
| `CircuitBriefingPage.tsx`                                          | `src/components/weekend/` | Briefing do circuito — ADAPTAR                                                                                                     |
| Modais offline (Gp/Practice/Qualifying/Sprint)                     | `src/components/weekend/` | Fluxos offline — ADAPTAR visual, lógica offline PRESERVADA                                                                         |
| `SessionSaveOverlay.tsx` / `SaveStatusIndicator.tsx`               | `src/components/weekend/` | Estados de save — ADAPTAR visual sobre `LoadingState`; **comportamento de persistência PRESERVADO** (gate: `test:session-save-ux`) |
| `isolatedWeStatePersistTests.ts` / `isolatedSessionSaveUxTests.ts` | `src/data/`               | Gates do fluxo de weekend state                                                                                                    |

## 11. Integridade e desgaste

| Item existente                                               | Local                               | Papel / adaptação futura (1:1)                                                   |
| ------------------------------------------------------------ | ----------------------------------- | -------------------------------------------------------------------------------- |
| `DEMO_INTEGRIDADE` (exemplo visual na galeria)               | `src/pages/qa/dsGalleryFixtures.ts` | Padrão visual de integridade (chassi/UP/câmbio) já demonstrado — só visual       |
| `engineConditionConfig.ts` / `engineWearConfigService.ts`    | `src/config/`, `src/services/`      | Desgaste de motor — PRESERVAR; painéis passam a usar `MetricCard`/`AttributeBar` |
| `aeroWearConfigService.ts` / `aeroWearPerformanceService.ts` | `src/services/`                     | Desgaste aero — PRESERVAR (painéis admin: `AdminAeroWearTuning.tsx`)             |
| `PowerUnitsPanel.tsx` / `FloorDiffuserPanel.tsx`             | `src/components/team/`              | P&D de peças — ADAPTAR visual, lógica intocada                                   |
| `PuConditionTests` / `PuIntegrityTests` / `AeroWearTests`    | `src/data/`                         | Gates das telas de desgaste                                                      |

## 12. Estratégia de adaptação visual 1:1 por grupo de páginas (futuro)

Regras gerais, válidas para TODOS os grupos (detalhamento por grupo em `REDESIGN-00-FUNDACAO.md`):

1. **Um grupo por vez**, começando pelo Grupo 01 (Entrada e Carreiras) no APEX-REDESIGN-01;
   nenhum grupo mistura telas de grupos diferentes.
2. **Substituição visual, nunca lógica:** handlers, services, resolvers e persistência
   permanecem referenciados exatamente como hoje; só a marcação JSX/estilos mudam.
3. **Componentes DS via barrel** (`@/components/ds`): `PageHeader`, `DsCard`,
   `DsDataTable`, `MetricCard`, `AttributeBar`, `StatusBadge`, `DsButton`,
   `LoadingState`/`EmptyState`/`ErrorState`, `DsModal`/`DsDrawer`/`ConfirmationDialog`.
4. **Cores esportivas sempre pelos tokens** (`SPORT_COLOR.tyre/flags/sectors`,
   `sportColors.ts`) — nunca hex inline novo.
5. **Gate de regressão obrigatório** antes do commit de cada grupo: as suítes
   `test:*` relacionadas às telas tocadas (seção 4 do relatório C), executadas em
   Node local/CI (impedimento atual da plataforma, registrado em `REDESIGN-00-FUNDACAO.md`).
6. **APEX-ASSET-CANON-01** em todas as telas: imagens só via resolvedores canônicos;
   pranchas são referência de layout, não fonte de assets.
7. **Adaptação 1:1 verificável:** para cada tela migrada, o relatório do grupo lista
   dado → componente antigo → componente novo, sem alteração de contrato de dados.

## 13. Confirmação de não-modificação nesta etapa

Nenhum arquivo de `src/` foi criado, alterado ou removido na Etapa D. Este documento
é o único artefato da etapa. Nenhum motor, regra, contrato, mercado, P&D, desgaste,
academia, homologação, idempotência, recibo, acumulador, persistência, coleção/schema
do PocketBase, autenticação ou página do jogo foi tocado.
