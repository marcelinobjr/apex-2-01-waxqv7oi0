# APEX-REDESIGN-00 — Etapa A: Auditoria e Plano do Design System — RELATÓRIO FINAL

> Documento de auditoria (somente leitura no código da aplicação). Nenhuma linha de
> código, componente, estilo, migration, asset ou backend foi alterada nesta etapa.
> Backend Skip Cloud (PocketBase) permanece FORA DE ESCOPO em todas as etapas.
> Versão do relatório: **0.0.7 → 0.0.8 (final da Etapa A)**.

---

## PARTE 1 — DIAGNÓSTICO (estado real, verificado por leitura)

### 1. Versão e commit de referência

- `package.json`: **"version": "0.0.7"**, nome interno `skip-react-template`.
- `src/config/version.ts` (fonte de verdade exibida no app): **APP_VERSION = 0.0.823**,
  APP_ENGINE_VERSION = `apex-engine-2.0.823`, APP_NAME = 'APEX GP Manager 2.0'.
- **Commit de referência (capturado):** `b0e5018c792327202f6cafdc708da532a483d086`
  (`refs/heads/main`). Toda a Etapa B em diante usa este commit como base de rollback.
- Referência remota: https://github.com/marcelinobjr/apex-gp-manager-2-0-skuogw348 (espelho).

### 2. Frameworks e bibliotecas

- **React 19.2.7** + react-dom; **react-router-dom 7.18.2**; **TypeScript 6.0.3**; **Vite 8.0.16** (Rolldown, cssMinify lightningcss, porta 8080, alias `@` → `src`).
- **Tailwind CSS 3.4.19** (v3, `tailwind.config.ts`) + `tailwindcss-animate`, `@tailwindcss/typography`, `@tailwindcss/aspect-ratio`.
- **shadcn/ui** completo em `src/components/ui/` sobre **@radix-ui** (accordion, alert-dialog, avatar, checkbox, collapsible, context-menu, dialog, dropdown, hover-card, label, menubar, navigation-menu, popover, progress, radio, scroll-area, select, separator, slider, slot, switch, tabs, toast, toggle, toggle-group, tooltip) + `class-variance-authority`, `clsx`, `tailwind-merge`, `cmdk`, `input-otp`, `react-day-picker`, `react-hook-form`, `zod 4`.
- **Ícones:** `lucide-react 0.577`. **Gráficos:** `recharts 3.8.1`. **Drawer:** `vaul`. **Tema:** `next-themes` (instalado, `darkMode: 'class'`). **Carrossel:** `embla-carousel-react` (sem uso ativo confirmado).
- **Toast: DOIS sistemas em paralelo** — `sonner 2.0.7` (montado no `App.tsx`) e radix-toast via `use-toast` + `ui/toaster`.
- **Backend SDK:** `pocketbase ~0.26.9` (`src/lib/pocketbase/client.ts`). Outros: `date-fns 4`, `react-resizable-panels`, PWA via `src/hooks/use-pwa.ts`.
- **Qualidade:** `oxlint`, `oxfmt`, `vitest` (sem testes vitest), `playwright` (sem suíte e2e visível), harness próprio em `scripts/run_*_suite.mjs`.

### 3. Configuração Tailwind e CSS global

- `tailwind.config.ts`: `darkMode: ['class']`; **fontFamily** `sans: Inter`, `display`/`numeric: Rajdhani`; todas as cores em `hsl(var(--token))`; **camada DS parcial já existente**: `panel`, `row`, `dim`, `gold`, `success`, `info`, `special`, `border-strong`, `danger-text`, `sidebar-*`, `chart-1..5`; `borderRadius` via `--radius`; `shadow.subtle/elevation`; easing `apple`.
- `src/main.css` (**1.696 linhas — maior risco da reformulação**): tokens HSL no `:root`; ~1.200 linhas de CSS por página (`.hero`, `.navbar`, `.catalog-card`, `.summary-card`, `.page-header`, `.detail-sheet`, `.filter-chips`, `.career-wizard-*`, `.auth-*`, `.token-card`, `.page-loader`…); correções históricas documentadas — **MOBILE-VIEWPORT-01** (overrides `dvh` com seletores por atributo `[class*='max-h-[94vh]']` + `!important`), **NW-SEASON-UI-01**, **SCROLLBAR-ALWAYS-01** (scrollbar global `*` com polegar vermelho F1); **camada responsiva `apx-*`** (`.apx-page`, `.apx-cards`, `.apx-table-scroll`, `.apx-action-bar`, `.apx-touch`) acoplada a `src/lib/alwaysVisibleScrollbar.ts`.
- Fontes carregadas por `@import` no próprio `main.css` (Inter 400/500/600, Rajdhani 500/600/700) — sem `@font-face` local.
- **Nota da revisão final:** o `:root` do `main.css` **já espelha a paleta aprovada** (com micro-derivações: `--primary` #00D8F0 vs #00D9F0; `--gold` #FFC300 vs #FFC400; `--success` #20D59C vs #20D69B; `--destructive` #FF1A3C vs #FF183B; `--foreground` #EEF3F6 vs #EDF2F6). A Etapa B normaliza essas 5 derivações dentro dos tokens `--ds-*` **sem alterar os valores legados** naquele momento — a normalização do legado acontece só no fim da Etapa D, grupo a grupo.

### 4. Fontes e hierarquia tipográfica

- **Inter** = corpo; **Rajdhani** = títulos/números/métricas. Escala ad-hoc: h1 de página 48px uppercase (34px mobile), card title 22px, seção 24–32px, eyebrow 9–11px uppercase com letter-spacing 0.1–0.12em, corpo 12–14px. **Não há escala tipográfica tokenizada.**

### 5. Inventário de componentes compartilhados (visão de árvore)

- **Estruturais:** `Layout.tsx` (shell + navbar + drawer mobile + diálogo de e-mail), `ProtectedRoute.tsx` (+ AccessDeniedScreen), `BetaAccessBlockScreen.tsx` (gate de convite), `PwaInstallPrompt.tsx`, `CatalogPage.tsx` (catálogo genérico: toolbar de busca/filtros + Sheet de detalhe).
- **Career:** `GridLineupControls.tsx` (**DriverAvatar, TeamEmblemAvatar**, DriverCombobox, DriverSelectWithAvatar, DriverProfileDialog, TeamProfileDialog), `DriverTechnicalCard`, `TeamTechnicalCard`, `FiaDriverLicensingDossier`, `RookieQuotaTrackerCard`, `SponsorNegotiationPanel`, `AcademyContractModal`, `TpcSessionModal`, `CommissionerSwapDialog` (+ ErrorBoundary), `OfflineConflictResolutionModal`, `BaseNavTabs`.
- **Admin:** 11 painéis (Users, Calendars, BetaInvites, CommercialBenefits, Careers, LineupPlanner, AeroWear/EngineWear/Superlicence/RookieQuota tuning, AuditPanel, CashInjectionSection).
- **Weekend/race:** FreePracticeSessionPage, QualifyingQ1/Stage, OfficialGridPage, RaceGridView, GridPresentationView, RaceGridHomologatedPanel, CircuitBriefingPage, modais offline (GP/Sprint/Quali/Practice), WeekendSimulationModal, **InteractivePitStopModal**, RaceStrategyConfigurator, StrategyEditorPanel + `useStrategyEditor`, StintEngineeringAnalysisPanel, LiveStrategyPanel, CircuitLiveMap, **SaveStatusIndicator**, **SessionSaveOverlay**, RaceLiveErrorBoundary.
- **Season/team/roster:** SeasonRecapModal, SeasonTeamReplacementModal, painéis 2027 (propagate/repair/identity), FloorDiffuserReservePanel, PowerUnitsPanel, Roster2028ExecutionPanel.
- **Kit shadcn** completo em `src/components/ui/` (padrão).

### 6. Rotas, layouts e navegação (`src/App.tsx`)

- Layout único: `<Route element={<Layout />}>` aninhando ~30 rotas — públicas (`/`, `/planos`, login/signup), carreira (`/painel`, `/carreiras`, `/carreira/nova`, `/equipe/*` 6 abas, `/temporada`, `/temporada/fim-de-semana/:eventId`, `/temporada/resultado/:eventId`, `/transfers`, `/transferencias`, `/categorias-base*`, `/academy`, `/pilotos`, `/motores`, `/estruturas`, `/equipes`, `/circuitos`, `/noticias`), live (`/corrida-live/:eventId`), admin (`/admin/*`).
- **Fora do Layout (padrão dev/QA):** `/qa/teste-a`, `/qa/roster-4b`, `/roster-2028`, `/radar-temporada`, `*` → NotFound.
- Padrões: navbar desktop + drawer mobile; tabs (`BaseNavTabs` + shadcn Tabs em ~12 telas); stepper CSS `.career-wizard-stepper` (sem componente); **breadcrumbs não existem**.

### 7. Modais, dialogs, drawers e overlays

- shadcn `Dialog` em ~30 arquivos; `Sheet` (CatalogPage, sidebar kit); `AlertDialog` em apenas 1 lugar (OfficialResultPage); kit `vaul` disponível e pouco usado; overlays próprios `SessionSaveOverlay` e `detail-sheet` do catálogo. Modais de sessão usam `max-h-[94vh]` com override global `94dvh !important`.

### 8. Sistema de feedback

- **Dois toasts em paralelo:** (a) `use-toast` + `ui/toaster` (modais offline, admin tuning, OfflineCareerPage); (b) **sonner** (Layout, ProtectedRoute, BetaAccess, admin).
- Carregamento: `.page-loader` (5 luzes F1, CSS puro), spinners ad-hoc, `Progress` shadcn; `Skeleton` quase não usado (Roster2028PreviewPage). **Não existem** EmptyState/ErrorState/RecoverableState reutilizáveis — padrões inline (`.empty-result`; `RaceLiveErrorBoundary` e `CommissionerSwapErrorBoundary` isolados).
- Persistência: `SaveStatusIndicator` (status por evento, escuta `registerSaveFeedbackListener`) e `SessionSaveOverlay` (banner mobile + overlay desktop) — já componentizados.

### 9. Assets oficiais — localização e carregamento

- **Resolvedor central:** `src/services/assetsResolver.ts` — `assetsResolver.{driver, teamEmblem, teamSmallLogo, teamCar, teamTopView, facility, engine, circuitSvg}`, cache em memória, **fallbacks estritos por tipo** (nunca mistura entidades), console.warn ao cair em placeholder.
- **Marca:** `src/data/brandAssets.ts` — WebP servidos do próprio backend PocketBase (coleção `brand_assets`): `marca-hero/fundo/logo/logo-solido/fabrica` + **sprites** (`sprite-pilotos` 16×16 com 255 células; `sprite-equipes`/`sprite-emblemas` 6×6 com 33; célula 192px) e helper `spriteStyle(tipo, index, tamanho)`.
- **Pilotos:** `src/data/driverResolver.ts` — mapa **1:1 estrito** `pil_XXXX → DRV_XXXX` (188 oficiais; 67 genéricos fora do mapa; regra QA-GESTAO-05A: nunca por índice/ordem); base ainda em `raw.githubusercontent.com` + placeholder canônico.
- **Equipes:** `CANONICAL_TEAM_CAR_NUMBERS` (33 equipes); emblemas `emblemas/emblema_*.jpg`; logos `logo_reduzida/lr_*.jpg`; carros `equipes/equipe_*.jpg`; vistas superiores `vista_superior/VS_*.jpg`.
- **Motores** (`motores/motor_NNN.jpg`), **instalações** (`FACILITY_PHOTO_MAP`, 9 mapeadas), **circuitos** (43 SVGs em `APEX2_circuitos_43/circuitos/svg/`).
- **Facade legado:** `src/lib/assets.ts` (`assets.circuit/team/driver/engine/manager/placeholder`) agregando brandAssets + driverResolver + assetsResolver — três camadas convivem.
- **Pneus:** 5 imagens locais em `src/assets/pneus/` (tyre-hard/medium/soft/intermediate/wet.jpg + duplicatas em pt sem referência confirmada) via `TYRE_COMPOUND_IMAGES` em `InteractivePitStopModal.tsx`, reutilizado por LiveStrategyPanel, FreePractice, Quali Q1/Stage, RaceLive e `STRATEGY_IMAGE_FOR` (raceStrategyService).
- **Lazy loading:** não há `loading="lazy"`/`decoding="async"` sistemático nem code-splitting por rota confirmado; a economia atual vem dos sprites WebP.

### 10. Acoplamento componente ↔ serviço

Componentes consomem diretamente: `careerService`, `teamManagement`, `types de` `raceEngine`/`raceInteractiveModel`/`raceReplay`, `tyreBoxService`, `rookieQuotaService`, `driverMarketService`, `lineupResolver`, `feederSeriesService`, `academy*Service`, `sponsorNegotiationService`, `commissionerSwap*`, `betaAccessService`, `userAnalyticsService`, `offline*Service`, `assetsResolver`. **Nenhum componente de UI escreve em coleção diretamente** — reestilizar é seguro desde que props, tipos e fluxos de persistência (SaveStatus/SessionSaveOverlay) sejam preservados; nunca alterar assinaturas de services.

### 11. Componentes esportivos homologados (contratos a preservar)

- **Identificação:** `DriverAvatar`/`TeamEmblemAvatar` (GridLineupControls), `resolveDriverPortrait` (mapa 1:1), `resolveTeamEmblem/SmallLogo/Car/TopView`, `spriteStyle`.
- **Retratos:** driverResolver + `generatedDriverPortraitsService` (gen\_… via `rookieRegistry`).
- **Pneus:** `TYRE_COMPOUND_IMAGES`, `TyreIcon`/`COMPOUND_*` (RaceStrategyConfigurator), `selectBestAvailableTyreSet`.
- **Bandeiras:** **não há asset visual** — nacionalidade é texto + ícone lucide `Flag`.
- **Classificação/grid:** `RaceGridView`, `GridPresentationView`, `OfficialGridPage`, `RaceGridHomologatedPanel`; acumuladores em services (`seasonStandingsAccumulator`, `resultAuthorityService`).
- **Estado de sessão/integridade:** `SaveStatusIndicator`, `SessionSaveOverlay`, `WeekendStateRecoveryPanel`, `weekendStateService`, `weekendGridReconciliation`.
- **Telemetria/estratégia/stints:** `CircuitLiveMap`, `LiveStrategyPanel`, `StintEngineeringAnalysisPanel`, `StrategyEditorPanel`/`useStrategyEditor`, `RaceStrategyConfigurator`.
- **Contrato da Etapa D:** trocar apenas a pele (tokens/classes); nunca a origem de dados nem as regras de fallback de asset.

---

## PARTE 2 — INVENTÁRIO COMPLETO COM CLASSIFICAÇÃO (REAPROVEITAR / ADAPTAR / CRIAR)

Legenda: **REAPROVEITAR** = existe, mantém nome/implementação; **ADAPTAR** = existe como
CSS/adiantado/caso isolado → vira componente do DS em `src/components/ds/`; **CRIAR** = não
existe. "Dep. negócio" = serviços/tipos de que o componente visual depende (a preservação
desses contratos é condição da reestilização; ver §10 e PARTE 3).

### 2.1 Estruturas de layout / navegação

| Item                                                        | Onde vive hoje                                  | Classificação    | Dep. negócio                                                          | Justificativa                                                                                                |
| ----------------------------------------------------------- | ----------------------------------------------- | ---------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `Layout` (shell + navbar + drawer mobile + troca de e-mail) | `src/components/Layout.tsx`                     | **REAPROVEITAR** | careerService (contagem de não-lidas), usePwa, pb.send paddock/unread | Estrutura sólida; na Etapa C só troca skins por tokens; navbar/drawer já responsivos                         |
| `ProtectedRoute` (+ AccessDeniedScreen)                     | `src/components/ProtectedRoute.tsx`             | **REAPROVEITAR** | AuthContext, userService                                              | Controle de acesso é área vetada; apenas reestilo da tela de bloqueio                                        |
| `BetaAccessBlockScreen`                                     | `src/components/BetaAccessBlockScreen.tsx`      | **REAPROVEITAR** | betaAccessService                                                     | Gate de convite com fluxo próprio; mudança só cosmética                                                      |
| `PwaInstallPrompt`                                          | `src/components/pwa/PwaInstallPrompt.tsx`       | **REAPROVEITAR** | usePwa                                                                | Isolado; nada a criar                                                                                        |
| `PageHeader`                                                | CSS `.page-header` (main.css)                   | **ADAPTAR**      | —                                                                     | Padrão repetido em todas as páginas; vira componente para unificar eyebrow/título/descrição                  |
| `ContextSidebar`                                            | — (só navbar top + drawer)                      | **CRIAR**        | —                                                                     | Navegação de contexto profunda (`/equipe/*` 6 abas) hoje por tabs; sidebar melhora navegação sem tocar rotas |
| `Breadcrumb`                                                | —                                               | **CRIAR**        | —                                                                     | Profundidade real (`/temporada/fim-de-semana/:eventId/corrida`) sem trilha; risco baixo, só adição           |
| `ResponsiveContainer`                                       | CSS `.apx-page`/`.apx-cards`                    | **ADAPTAR**      | alwaysVisibleScrollbar.ts                                             | Encapsula a camada `apx-*`; cuidado com SCROLLBAR-ALWAYS-01                                                  |
| `BaseNavTabs` → `NavigationTabs`                            | `src/components/career/BaseNavTabs.tsx`         | **ADAPTAR**      | —                                                                     | Funciona, mas usa `bg-rose-500` hardcoded fora de tokens; primeira migração de cor real                      |
| `SessionStepper`                                            | CSS `.career-wizard-stepper` (CreateCareerPage) | **ADAPTAR**      | careerService (criação)                                               | Só existe no wizard de carreira; genericizar sem mudar o fluxo                                               |

### 2.2 Componentes básicos / primitivos

| Item                                                                                                                                                                                                                                                                                                                                                     | Onde vive hoje                                                                                                               | Classificação    | Dep. negócio                                                                                                               | Justificativa                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Button, Input, Label, Select, Checkbox, RadioGroup, Slider, Switch, Textarea, Form/FormField, Card, Badge, Tabs, Tooltip, Popover, DropdownMenu, ScrollArea, Progress, Avatar, Separator, Collapsible, Accordion, Command, Calendar, DatePicker, Resizable, HoverCard, Menubar, NavigationMenu, Toggle, ToggleGroup, ContextMenu, Alert, Table, Carousel | `src/components/ui/*` (shadcn + Radix)                                                                                       | **REAPROVEITAR** | —                                                                                                                          | Kit padrão, acessível, estável; estilização via tokens; nenhuma razão para reescrever                                                      |
| Toast                                                                                                                                                                                                                                                                                                                                                    | **2 sistemas**: `use-toast`+`ui/toaster` (radix) e `sonner`                                                                  | **ADAPTAR**      | —                                                                                                                          | **Decisão da Etapa A: padronizar no sonner** (`richColors`, já montado no App.tsx); radix-toast entra em deprecação gradual, grupo a grupo |
| IconButton                                                                                                                                                                                                                                                                                                                                               | `Button size="icon"` usado inline                                                                                            | **ADAPTAR**      | —                                                                                                                          | Padrão recorrente sem nome próprio; encapsular p/ padronizar `aria-label`                                                                  |
| SearchInput / Combobox                                                                                                                                                                                                                                                                                                                                   | `Command` (cmdk) + toolbar do `CatalogPage`                                                                                  | **ADAPTAR**      | —                                                                                                                          | Busca com limpar/filtro reescrita várias vezes; unificar                                                                                   |
| FilterBar                                                                                                                                                                                                                                                                                                                                                | CSS `.filter-chips` (CatalogPage e telas)                                                                                    | **ADAPTAR**      | —                                                                                                                          | Chips de filtro em CSS solto; vira componente                                                                                              |
| MetricCard / StatCard                                                                                                                                                                                                                                                                                                                                    | CSS `.summary-card` / `.mini-stats`                                                                                          | **ADAPTAR**      | —                                                                                                                          | KPIs em CSS solto repetido; unificar com tokens                                                                                            |
| AttributeBar                                                                                                                                                                                                                                                                                                                                             | barras inline de Driver/TeamTechnicalCard                                                                                    | **ADAPTAR**      | dados de atributos vindos de services                                                                                      | Padrão de barra de atributo repetido; extrair SEM alterar cálculo dos valores (services)                                                   |
| StatusBadge                                                                                                                                                                                                                                                                                                                                              | `Badge` com paleta espalhada inline                                                                                          | **ADAPTAR**      | —                                                                                                                          | Semânticas de status reescrevidas por tela; unificar                                                                                       |
| Skeleton loading                                                                                                                                                                                                                                                                                                                                         | `ui/skeleton` quase não usado (só Roster2028PreviewPage)                                                                     | **REAPROVEITAR** | —                                                                                                                          | Componente existe e é adequado; aumentar adoção na Etapa C                                                                                 |
| LoadingState (page loader)                                                                                                                                                                                                                                                                                                                               | CSS `.page-loader` (5 luzes F1)                                                                                              | **ADAPTAR**      | —                                                                                                                          | Estética própria a preservar; vira componente em vez de CSS global                                                                         |
| EmptyState                                                                                                                                                                                                                                                                                                                                               | CSS `.empty-result` + padrões inline                                                                                         | **ADAPTAR**      | —                                                                                                                          | Sem componente; unificar                                                                                                                   |
| ErrorState / RecoverableState                                                                                                                                                                                                                                                                                                                            | `RaceLiveErrorBoundary`, `CommissionerSwapErrorBoundary`, WeekendStateRecoveryPanel, OfflineConflictResolutionModal (ad-hoc) | **ADAPTAR**      | RaceLiveErrorBoundary → `/backend/v1/telemetry/client-error`; OfflineConflictResolution → offlineConflictResolutionService | Padrões existem mas inline; extrair SEM tocar a telemetria nem a resolução de conflitos                                                    |
| ConfirmationDialog                                                                                                                                                                                                                                                                                                                                       | `AlertDialog` só em OfficialResultPage; Dialog de confirmação ad-hoc em ~10 telas                                            | **ADAPTAR**      | —                                                                                                                          | AlertDialog subutilizado; padronizar confirmações destrutivas nele                                                                         |
| **Breadcrumb**                                                                                                                                                                                                                                                                                                                                           | —                                                                                                                            | **CRIAR**        | —                                                                                                                          | ver 2.1                                                                                                                                    |
| DisabledState                                                                                                                                                                                                                                                                                                                                            | ad-hoc (`disabled` + opacity)                                                                                                | **CRIAR**        | —                                                                                                                          | Padronizar aparência/ARIA de desabilitado                                                                                                  |
| Galeria DS                                                                                                                                                                                                                                                                                                                                               | —                                                                                                                            | **CRIAR**        | —                                                                                                                          | `src/pages/DesignSystemGalleryPage.tsx` + rota `/qa/design-system` (ver PARTE 4)                                                           |

### 2.3 Modais, dialogs, drawers, overlays e toasts (feedback de persistência)

| Item                                       | Onde vive hoje                                             | Classificação    | Dep. negócio                                                                           | Justificativa                                                                            |
| ------------------------------------------ | ---------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| shadcn `Dialog`                            | ~30 arquivos                                               | **REAPROVEITAR** | —                                                                                      | Primitivo Radix; acessibilidade já resolvida                                             |
| `Sheet` (drawer lateral)                   | CatalogPage + kit                                          | **REAPROVEITAR** | —                                                                                      | Padrão de detail-sheet está bom                                                          |
| `AlertDialog`                              | OfficialResultPage                                         | **REAPROVEITAR** | —                                                                                      | Expandir uso na Etapa C                                                                  |
| Drawer (vaul)                              | kit instalado, pouco usado                                 | **REAPROVEITAR** | —                                                                                      | Sem necessidade de mudança                                                               |
| `SessionSaveOverlay`                       | `src/components/weekend/SessionSaveOverlay.tsx`            | **REAPROVEITAR** | é acionado por `isPersistingTransition` das páginas de sessão (weekendStateService)    | Contrato `{isSaving, message}` simples e comportamento mobile (banner top) já homologado |
| `SaveStatusIndicator`                      | `src/components/weekend/SaveStatusIndicator.tsx`           | **REAPROVEITAR** | `registerSaveFeedbackListener` (seasonEventResultsService); emite `toast.error` sonner | Estados IDLE/SAVING/SAVED/ERROR/OFFLINE homologados; não alterar lógica de eventos       |
| Toasts dos modais de sessão                | `use-toast` radix                                          | **ADAPTAR**      | modais offline (offlineGpService etc.)                                                 | Migrar chamadas para sonner, sem mudar textos/timing                                     |
| `WeekendSimulationModal`                   | `src/components/weekend/WeekendSimulationModal.tsx`        | **REAPROVEITAR** | weekendSimulationService                                                               | Modal funcional, reestilo apenas                                                         |
| `InteractivePitStopModal`                  | `src/components/InteractivePitStopModal.tsx` (679 l.)      | **REAPROVEITAR** | raceInteractiveModel, TYRE_COMPOUND_IMAGES, comandos de pit                            | Também exporta `TYRE_COMPOUND_IMAGES` (contrato de pneus); reestilo sem tocar export     |
| Modais offline (GP/Sprint/Quali/Practice)  | `src/components/weekend/Offline*.tsx`                      | **ADAPTAR**      | offline\*Service, offlineStorage                                                       | Usam radix-toast e paleta ad-hoc; migrar toast e cores sem tocar persistência            |
| `SeasonRecapModal`                         | `src/components/season/SeasonRecapModal.tsx`               | **REAPROVEITAR** | seasonRecapService                                                                     | Reestilo apenas                                                                          |
| `SeasonTeamReplacementModal`               | `src/components/season/SeasonTeamReplacementModal.tsx`     | **REAPROVEITAR** | seasonTeamReplacementService                                                           | Reestilo apenas                                                                          |
| `AcademyContractModal` / `TpcSessionModal` | `src/components/career/*`                                  | **ADAPTAR**      | academyContractService, tpcService                                                     | UI adiantada com cores hardcoded; migrar tokens sem tocar regras                         |
| `CommissionerSwapDialog` (+ErrorBoundary)  | `src/components/career/CommissionerSwapDialog.tsx`         | **REAPROVEITAR** | commissionerSwapService/Core                                                           | Fluxo crítico de comissários; só pele                                                    |
| `OfflineConflictResolutionModal`           | `src/components/career/OfflineConflictResolutionModal.tsx` | **REAPROVEITAR** | offlineConflictResolutionService                                                       | Fluxo de conflito homologado; só pele                                                    |
| `WeekendStateRecoveryPanel`                | `src/components/season/WeekendStateRecoveryPanel.tsx`      | **REAPROVEITAR** | weekendStateService                                                                    | Recuperação de estado; só pele                                                           |

### 2.4 Dependências visuais ↔ serviços de negócio (resumo do risco)

- Quase todas as telas consomem services diretamente (§10). **Consequência para as
  Etapas C/D:** a troca é sempre "pele por cima do contrato": mesmas props, mesmos
  tipos, mesmos fluxos de persistência. Nenhuma classificação acima exige mudar
  assinatura de service.
- Os únicos pontos de reescrita real (ADAPTAR) são CSS solto (`.page-header`,
  `.summary-card`, `.filter-chips`, `.career-wizard-stepper`, `.apx-*`) e o dualismo
  de toasts — ambos fora do caminho crítico de persistência.

---

## PARTE 3 — COMPONENTES ESPORTIVOS HOMOLOGADOS: CONTRATOS E PRESERVAÇÃO

Princípio único: **preservar comportamento = preservar props/tipos + origem de dados +
regras de fallback de asset**. A Etapa D troca exclusivamente classes/cores por tokens
`--ds-*` e nunca assinatura, ordenação, cálculo ou resolução de asset.

### 3.1 Identificação de equipes e pilotos

| Componente/contrato                                             | Arquivo                                        | Contrato (props relevantes)                                                                                                        | Estratégia de preservação                                                                      |
| --------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `DriverAvatar`                                                  | `src/components/career/GridLineupControls.tsx` | props: driverId, size/variantes visuais, `className`; resolvedor: `getDriverPortrait(id)` (lib/assets reexporta de driverResolver) | Reaproveitar; trocar só classes. Fallback de retrato (`DRIVER_PORTRAIT_PLACEHOLDER`) é sagrado |
| `TeamEmblemAvatar`                                              | idem                                           | props: teamId/tamanho; resolvedor: `assetsResolver.teamEmblem/teamSmallLogo`                                                       | idem; nunca misturar fallback de piloto com de equipe                                          |
| `spriteStyle('pilotos'\|'equipes'\|'emblemas', index, tamanho)` | `src/lib/assets.ts`                            | retorna `backgroundImage/Size/Position` da célula do sprite (16×16 pilotos, 6×6 equipes/emblemas, célula 192px)                    | NÃO mexer: cálculo de célula é contrato de asset                                               |
| `CANONICAL_TEAM_CAR_NUMBERS` (33 equipes)                       | `src/services/assetsResolver.ts`               | mapa teamId→número canônico                                                                                                        | Não tocar                                                                                      |
| `findCanonicalDriver(id)`                                       | `src/data/game.ts`                             | resolução canônica id→piloto                                                                                                       | Não tocar                                                                                      |

### 3.2 Retratos de pilotos

| Item                                                                                                                          | Arquivo                                                             | Contrato                                                                                                                                          | Estratégia                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `getDriverPortrait / getDriverPortraitCode / DRIVER_PORTRAIT_BY_ID / DRIVER_PORTRAITS_BASE_URL / DRIVER_PORTRAIT_PLACEHOLDER` | `src/data/driverResolver.ts` (reexportados por `src/lib/assets.ts`) | mapa 1:1 estrito `pil_XXXX → DRV_XXXX`; 188 oficiais; 67 genéricos fora do mapa caem no placeholder (regra QA-GESTAO-05A: nunca por índice/ordem) | Intocável. Suíte gate: `test:driver-licence-02a`, `test:rookie-portraits*` se existir; no mínimo visual na galeria |
| `generatedDriverPortraitsService`                                                                                             | `src/services/generatedDriverPortraitsService.ts`                   | retratos gerados para rookies (`gen_…` via `rookieRegistry`)                                                                                      | Intocável; aparece na galeria apenas como fixture estática                                                         |

### 3.3 Indicadores de pneus

| Item                                                                      | Arquivo                                                                                         | Contrato                                                                                                                       | Estratégia                                                                                                                               |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `TYRE_COMPOUND_IMAGES`                                                    | `src/components/InteractivePitStopModal.tsx` (export)                                           | mapa composto→imagem local de `src/assets/pneus/` (S/M/H/I/W)                                                                  | Reaproveitar export; consumido por LiveStrategyPanel, FreePractice, Quali Q1/Stage, RaceLive, raceStrategyService (`STRATEGY_IMAGE_FOR`) |
| `getCompoundBadgeData(compound)`                                          | `src/components/weekend/RaceGridView.tsx` (export)                                              | `{code: 'S'\|'M'\|'H'\|'I'\|'W', badgeStyle: string(Tailwind)}` → cores oficiais de badge (vermelho/amarelo/branco/verde/azul) | As CORES de composto são semântica esportiva oficial — **permanecem fora da paleta do DS**; a troca é só a classe da borda/typo          |
| `COMPOUND_BAR_COLOR`, `COMPOUND_SHORT`, `COMPOUND_LABEL`, `compoundShort` | `src/services/strategyEditorService.ts`, `src/services/raceReplay.ts`, RaceStrategyConfigurator | hex/rgb hardcoded — semântica esportiva (cor da barra de stint)                                                                | Etapa D: mover para um módulo de cores esportivas (`src/design-system/sportColors.ts` — CRIAR), mantendo valores idênticos               |
| `selectBestAvailableTyreSet`                                              | `src/services/tyreBoxService.ts`                                                                | escolha de jogo disponível no estoque físico                                                                                   | **Regra de negócio — intocável**                                                                                                         |

### 3.4 Bandeiras de corrida

| Item                                                                                                                                                                                           | Arquivo                                     | Contrato                                                             | Estratégia                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `activeYellowFlags: {id, sector: 1\|2\|3, driverShort, reason}[]` e `activeNeutralization: {type: 'NONE'\|'VSC'\|'SAFETY_CAR'\|'RED_FLAG', phase, reason, incidentSector, scBunchingProgress}` | `src/components/CircuitLiveMap.tsx` (props) | render de setor amarelo/SC/VSC/red flag sobre o SVG do circuito      | Reaproveitar; cores de bandeira (amarelo/verde/xadrez/vermelho) são **semântica esportiva**, fora da paleta |
| Semáforo de avaliação `VERDE/AMARELO/VERMELHO` (`LIGHT_STYLES`)                                                                                                                                | `src/pages/SeasonRadarPage.tsx`             | classes Tailwind por status                                          | idem                                                                                                        |
| **Bandeiras nacionais**                                                                                                                                                                        | —                                           | **não há asset visual**: nacionalidade é texto + ícone lucide `Flag` | Etapa D não cria asset novo de nacionalidade (mudança de dados/asset — fora de escopo)                      |

### 3.5 Classificação esportiva / grid

| Item                                 | Arquivo                                                                   | Contrato                                                                                                                                                                                                                                 | Estratégia                                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `RaceGridSlot` / `RaceGridViewProps` | `src/components/weekend/RaceGridView.tsx`                                 | slots com position, driverId/Short/Name/Number, teamId/Name/Code/Color, compound, tyreWearPct, tyreSetId, startsFromPitLane, lapDeficit, isPlayerTeam, status, penaltyPositions/Reason, qualifyingTimeS; ações `onAction/onSelectDriver` | Reaproveitar: a interface é o contrato canônico de grid — qualquer reestilo mantém todos os campos renderizados |
| `GridPresentationViewProps`          | `src/components/weekend/GridPresentationView.tsx`                         | consome `weekendState.officialGrid / sprintGrid` (`OfficialGridEntry`) e converte p/ `RaceGridSlot` SEM reordenar tempos nem inventar ordem; proteção GRID-NAV-UNLOCK-01 no botão "Iniciar corrida"                                      | Reaproveitar; não tocar no mapeamento de entrada nem na proteção de duplo clique                                |
| `OfficialGridPage`                   | `src/pages/OfficialGridPage.tsx`                                          | página de grid oficial + AlertDialog de confirmação                                                                                                                                                                                      | Reaproveitar                                                                                                    |
| `RaceGridHomologatedPanel`           | `src/components/weekend/RaceGridHomologatedPanel.tsx`                     | props `{eventId, trackName, isSprintWeekend}`; navega p/ `/temporada/corrida-live/:eventId`                                                                                                                                              | Reaproveitar                                                                                                    |
| Acumuladores de classificação        | `src/services/seasonStandingsAccumulator.ts`, `resultAuthorityService.ts` | fonte canônica de pontos/ordem                                                                                                                                                                                                           | **Fora de alcance visual — intocável**                                                                          |

### 3.6 Estado de sessão e integridade de componentes

| Item                                                | Arquivo                                         | Contrato                                                                                                                              | Estratégia                                         |
| --------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `SaveStatusIndicator`                               | weekend/SaveStatusIndicator.tsx                 | escuta `registerSaveFeedbackListener` (SaveFeedbackEvent: IDLE/SAVING/SAVED/ERROR/OFFLINE por eventId); comportamento mobile compacto | Reaproveitar 1:1                                   |
| `SessionSaveOverlay`                                | weekend/SessionSaveOverlay.tsx                  | `{isSaving, message}`; banner top no mobile, overlay central no desktop                                                               | Reaproveitar 1:1                                   |
| `weekendStateService` / `weekendGridReconciliation` | services                                        | persistência e reconciliação do estado do fim de semana                                                                               | Intocáveis                                         |
| `RaceLiveErrorBoundary`                             | `src/components/race/RaceLiveErrorBoundary.tsx` | captura throw de render, envia telemetria p/ `/backend/v1/telemetry/client-error`, nunca oculta dados de corrida                      | Reaproveitar; telemetria é comportamento, não pele |

### 3.7 Telemetria, estratégias e stints

| Item                                                                        | Arquivo                                                  | Contrato                                                                                                                                                                                                                                                                                     | Estratégia                                                                       |
| --------------------------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `CircuitLiveMapProps`                                                       | `src/components/CircuitLiveMap.tsx`                      | `circuitObj: Circuit`, `liveOrder: {car: ReplayCarFrame, drv, res}[]`, `currentLap/totalLaps`, `referenceLapTimeS`, `isFinished`, `isRedFlagFrozen`, `selectedDriverId/onSelectDriver`, bandeiras (3.4); carrega SVG canônico via `assetsResolver.circuitSvg(id)` (#track/#pit/#finish_line) | Reaproveitar; a carga/parse do SVG é contrato de asset                           |
| `LiveStrategyPanel` + `computeLiveStrategyView(plan, driverId, currentLap)` | `src/components/race/LiveStrategyPanel.tsx`              | somente leitura: plano confirmado, stint atual, próxima janela; cruzamento por driverId (nunca entre carros); usa TYRE_COMPOUND_IMAGES                                                                                                                                                       | Reaproveitar; o export `computeLiveStrategyView` é contrato de teste             |
| `StrategyEditorPanel` + `useStrategyEditor`                                 | weekend/StrategyEditorPanel.tsx + useStrategyEditor.ts   | props `{preview, event, isSprint, draft, onApply, onBlockedChange}`; CRUD de estratégias; bloqueio por estoque físico; mobile 390px car1/car2                                                                                                                                                | Reaproveitar; reuso do `StrategyTimeline` homologado do RaceStrategyConfigurator |
| `RaceStrategyConfigurator` (inclui `StrategyTimeline`)                      | `src/components/RaceStrategyConfigurator.tsx` (1.443 l.) | editor A/B/C + timeline por volta                                                                                                                                                                                                                                                            | Reaproveitar; reestilo via tokens                                                |
| `StintEngineeringAnalysisPanelProps`                                        | weekend/StintEngineeringAnalysisPanel.tsx                | `{sessionData: FreePracticeSessionData, activeCar: 1\|2, driverName, circuit, onNavigateToSetup}`; análise de `buildStintEngineeringAnalysis` (5 parâmetros homologados, sem cambagem)                                                                                                       | Reaproveitar; conteúdo técnico é regra esportiva                                 |
| `InteractivePitStopModal`                                                   | src/components/InteractivePitStopModal.tsx               | modal de comando de pit + `TYRE_COMPOUND_IMAGES`                                                                                                                                                                                                                                             | Reaproveitar                                                                     |

**Resumo da estratégia de preservação (Etapa D):** para cada componente acima, (1) rodar
a suíte gate correspondente ANTES do toque, (2) trocar apenas classes hex→token, (3)
rodar a suíte DEPOIS, (4) conferir na galeria com fixture estática. Cores de composto de
pneu, bandeiras de corrida, cores de equipe e semáforo de radar **não entram na paleta
do DS** — recebem módulo próprio (`sportColors.ts`) com valores idênticos aos atuais.

---

## PARTE 4 — MAPEAMENTO DE QA (páginas de dev, suítes e homologação da galeria)

### 4.1 Páginas de desenvolvimento/QA existentes

| Rota               | Arquivo                               | Papel                                                                                                                                         | Proteção                                     |
| ------------------ | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `/qa/teste-a`      | `src/pages/QaTesteAPage.tsx`          | execução real da suíte ADG-01..17 no navegador, fixtures 100% em memória (sem auth, sem dados reais)                                          | pública, fora do Layout                      |
| `/qa/roster-4b`    | `src/pages/QaRoster4bPage.tsx`        | suíte RRG2B-01..07 em memória + provas contra hook real (regularização contratual 2028)                                                       | pública, fora do Layout                      |
| `/roster-2028`     | `src/pages/Roster2028PreviewPage.tsx` | preview READ-ONLY da regularização de elencos 2028 (auditoria sem escrita)                                                                    | pública, fora do Layout                      |
| `/radar-temporada` | `src/pages/SeasonRadarPage.tsx`       | Radar da Temporada com estados LOADING/LOGIN_REQUIRED/NO_DATA/QUERY_ERROR/READY_REAL; fixture 2028 como fallback explícito ("DADOS DE TESTE") | envolta em ProtectedRoute no próprio arquivo |
| `/admin/*`         | `src/pages/AdminPage.tsx`             | 11 painéis admin + páginas internas de QA (ex.: validação de integridade do DriverProfileDialog)                                              | `ProtectedRoute requireAdmin`                |

**Padrão para a galeria:** rota solta **fora do Layout**, igual às existentes —
`/qa/design-system` com `ProtectedRoute requireAdmin` (restrita a dev/admin), fixtures
estáticas (sem PocketBase, sem dados de carreira real).

### 4.2 Suítes de regressão existentes (nomes e cobertura)

Execução: `npm test` (`scripts/test.js`) ou scripts `scripts/run_*_suite.mjs` via npm
`test:*` (~100 scripts). Harness Node puro sobre `src/data/isolated*Tests.ts`. As de
gate para o redesign (obrigatórias antes/depois de cada toque visual):

| Suíte (npm)                                                                                                                                                                                                     | Fonte                                                      | O que cobre                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `test:session-save-ux`                                                                                                                                                                                          | isolatedSessionSaveUxTests.ts                              | UX de save das sessões (SessionSaveOverlay/SaveStatusIndicator), WSP-11 feedback visual                |
| `test:grid-visual`                                                                                                                                                                                              | isolatedGridVisualTests.ts (1.249 l.)                      | render visual do grid (RaceGridView/GridPresentationView), 90% da classificação, pit lane, penalidades |
| `test:local-view`                                                                                                                                                                                               | isolatedLocalViewTests.ts                                  | visão local/offline das telas                                                                          |
| `test:team-inventory-view`                                                                                                                                                                                      | isolatedTeamInventoryViewTests.ts                          | views de inventário da equipe                                                                          |
| `test:offline-mutation`                                                                                                                                                                                         | isolatedOfflineMutationTests.ts                            | mutações offline                                                                                       |
| `test:race-red-01`, `test:redflag-restart`, `test:rf-term-snapshot`                                                                                                                                             | isolatedRaceRed01 / RedFlagRestart / RfTermSnapshot        | bandeiras e reinício de corrida (contrato 3.4)                                                         |
| `test:race-classification-90pct`                                                                                                                                                                                | isolatedRaceClassification90PctTests                       | classificação ≥90% (contrato 3.5)                                                                      |
| `test:result-authority`                                                                                                                                                                                         | isolatedResultAuthorityTests                               | autoridade de resultados oficiais                                                                      |
| `test:tyre-box`, `test:tyre-sync`, `test:starting-tyre-id`, `test:tyre-plan-id`, `test:tyre-start-bug`, `test:tyre-wear-02`                                                                                     | isolatedTyre\*                                             | pneus (contrato 3.3)                                                                                   |
| `test:quali-setup`, `test:quali-save-perf`                                                                                                                                                                      | isolatedQuali\*                                            | classificação (save perf)                                                                              |
| `test:weekend-simulation`                                                                                                                                                                                       | isolatedWeekendSimulationTests                             | simulação de fim de semana                                                                             |
| `test:offline-practice/qualifying/sprint/gp`, `test:offline-sync`, `test:offline-sync-conflicts`                                                                                                                | isolatedOffline\*                                          | modais/persistência offline                                                                            |
| `test:race-live-01b` (fonte isolatedRaceLive01BTest.ts)                                                                                                                                                         | —                                                          | painel live                                                                                            |
| `test:econ-audit/balance/ai-solvency`, `test:spend-suite`, `test:fin-sponsor`, `test:sponsor-negotiation`, `test:commercial-*`                                                                                  | isolatedEcon\* / Spend / FinSponsor / Sponsor / Commercial | economia/mercado (área vetada — rodam como canário)                                                    |
| `test:academy-*`, `test:tl1-*`, `test:rookie-*`, `test:tpc-reserve`, `test:reserve-integration`                                                                                                                 | isolatedAcademy* / Rookie* / Tpc* / Reserve*               | academia/rookies/reservas (vetada — canário)                                                           |
| `test:driver-lifecycle`, `test:driver-licence-02a`, `test:driver-neg-suit`, `test:ai-driver-market`, `test:circuit-catalog`, `test:career-scoping`, `test:user-analytics`, `test:beta-access`, `test:app-cache` | variados                                                   | carreira/catálogo/infra (canário)                                                                      |
| `npm run lint` (oxlint src) e `vite build`                                                                                                                                                                      | —                                                          | gate de build/lint de cada commit                                                                      |

### 4.3 O que deve ser executado na homologação da galeria (Etapa F)

- **Rota prevista:** `/qa/design-system` (fora do Layout, `requireAdmin`), fixtures
  estáticas — pilotos/equipes fictícios, valores inventados; **nunca** dados reais de
  carreira (a carreira real `dz6x70tw5ce3vbr` citada em comentários do código não deve
  ser tocada por QA visual).
- **Checklist por seção da galeria:** primitivos, componentes básicos, esportivos
  (retratos via sprite/placeholder, pneus S/M/H/I/W, bandeiras, grid com slot
  isPlayerTeam/penalizado/pit lane, overlay/indicador de save) — cada item com os dois
  temas de superfície (bg/panel/row/card) para validar contraste.
- **Viewports:** 1440×900, 1920×1080, 768×1024, 390×844, 360×800.
- **Contraste:** AA (4,5:1 texto; 3:1 texto grande e contornos de controle) validado por
  script na própria galeria (tabela de pares token→resultado) — ver PARTE 5.
- **Teclado/foco:** Tab/Shift-Tab em todos os primitivos Radix; Enter/Espaço em botões;
  Escape fecha dialogs; foco visível (sem remoção de outline).
- **Reduced motion:** `motion-safe:`/`motion-reduce:` nos novos componentes; luzes do
  `.page-loader` e animações da live map com caminho reduzido.
- **dvh:** conferir que nenhum componente novo usa `h-screen`/`100vh`; manter os hacks
  MOBILE-VIEWPORT-01 intactos até a migração total.
- **Gates de suíte (obrigatórios na homologação):** session-save-ux, grid-visual,
  local-view, team-inventory-view, race-live-01b, race-red-01, result-authority +
  `npm run lint` + `vite build`. Áreas vetadas (economia, academia, mercado) rodam como
  canário para provar que nenhum toque visual vazou nelas.

---

## PARTE 5 — ANÁLISE DA PALETA APROVADA E VARIAÇÕES SEMÂNTICAS

### 5.1 Valores e mapeamento para tokens `--ds-*`

A paleta aprovada (12 cores) espelha quase 1:1 o `:root` atual do `main.css` (com as 5
micro-derivações anotadas na §3). Mapeamento canônico para a Etapa B:

| Cor aprovada    | Hex       | Token `--ds-*`        | Espelha (legado)                                                                   | Papel                                                      |
| --------------- | --------- | --------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Background      | `#0E171D` | `--ds-bg`             | `--background` 204 35% 8%                                                          | fundo da aplicação                                         |
| Surface         | `#101E28` | `--ds-surface`        | `--panel`/`--popover`/`--sidebar-background` 205 43% 11%                           | navbar, menu, popover                                      |
| Elevated / Card | `#152B36` | `--ds-surface-raised` | `--card` 200 44% 15%                                                               | cartões; `--row` (linha/hover) fica entre surface e raised |
| Border          | `#2D5367` | `--ds-border`         | `--border`/`--input` 201 39% 29% (`--border-strong` #417895 é derivação existente) | linhas, inputs                                             |
| Primary         | `#00D9F0` | `--ds-primary`        | `--primary` 186 100% 47% (#00D8F0)                                                 | ciano da marca; `--ring`                                   |
| Accent (ouro)   | `#FFC400` | `--ds-accent`         | `--gold` 46 100% 50% (#FFC300)                                                     | destaques, eyebrow                                         |
| Success         | `#20D69B` | `--ds-success`        | `--success` 161 74% 48% (#20D59C)                                                  | sucesso                                                    |
| Danger          | `#FF183B` | `--ds-danger`         | `--destructive` 351 100% 55% (#FF1A3C); `--danger-text` #FF5770 como TEXTO         | erro/destrutivo                                            |
| Text            | `#EDF2F6` | `--ds-text`           | `--foreground` 207 33% 95% (#EEF3F6)                                               | texto principal                                            |
| Text muted      | `#A0B7C3` | `--ds-text-muted`     | `--muted-foreground` 201 23% 70% (#A1B8C4)                                         | texto secundário                                           |
| Info            | `#81BDF7` | `--ds-info`           | `--info` 209 88% 74%                                                               | informação                                                 |
| Special         | `#BF92FF` | `--ds-special`        | `--special` 265 100% 79% (#C194FF)                                                 | especial/raro                                              |

Tokens de primeiro plano já resolvidos no legado e mantidos como pares: `--primary-foreground` (escuro sobre ciano, 10,42:1) e `--destructive-foreground` (escuro sobre vermelho, 4,72:1) — **branco sobre ciano/vermelho reprova AA** e é proibido no DS.

### 5.2 Validação de contraste (WCAG 2.x, taxa ≥ 4,5:1 texto normal / ≥ 3:1 grande e contornos)

| Par texto→fundo                                            | Razão    | Resultado                                                                                                                    |
| ---------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `#EDF2F6` texto → `#0E171D` bg                             | ≈ 15,0:1 | ✅ AAA                                                                                                                       |
| `#EDF2F6` → `#101E28` surface                              | ≈ 13,5:1 | ✅ AAA                                                                                                                       |
| `#EDF2F6` → `#152B36` card                                 | ≈ 11,6:1 | ✅ AAA                                                                                                                       |
| `#A0B7C3` muted → `#0E171D`                                | ≈ 8,0:1  | ✅ AAA                                                                                                                       |
| `#A0B7C3` muted → `#152B36` card                           | ≈ 6,3:1  | ✅ AA                                                                                                                        |
| `#00D9F0` (como texto) → `#0E171D` bg                      | ≈ 9,8:1  | ✅ AAA                                                                                                                       |
| `#00D9F0` (como texto) → `#152B36` card                    | ≈ 7,8:1  | ✅ AA                                                                                                                        |
| `#FFC400` (como texto) → `#0E171D`                         | ≈ 10,3:1 | ✅ AAA                                                                                                                       |
| `#FFC400` → `#152B36` card                                 | ≈ 8,2:1  | ✅ AA                                                                                                                        |
| `#20D69B` (como texto) → `#0E171D`                         | ≈ 8,9:1  | ✅ AAA                                                                                                                       |
| `#FF183B` (como texto) → `#0E171D`                         | ≈ 3,3:1  | ⚠️ só texto GRANDE (3:1); texto normal usa `--danger-text` #FF5770 (≈4,7:1) — regra já vigente no legado                     |
| `#81BDF7` (como texto) → `#152B36`                         | ≈ 6,2:1  | ✅ AA                                                                                                                        |
| `#BF92FF` (como texto) → `#152B36`                         | ≈ 5,1:1  | ✅ AA                                                                                                                        |
| `#0E171D` (foreground escuro) → `#00D9F0` botão primário   | ≈ 9,8:1  | ✅ AAA                                                                                                                       |
| `#0E171D` (foreground escuro) → `#FF183B` botão destrutivo | ≈ 3,3:1  | ⚠️ AA para texto grande/uppercase bold (padrão atual de botões); texto normal destrutivo prefere texto claro sobre bg escuro |
| `#0E171D` → `#20D69B` botão sucesso                        | ≈ 8,9:1  | ✅ AAA                                                                                                                       |
| `#2D5367` border sobre `#152B36` card                      | ≈ 1,6:1  | ✅ para contorno decorativo; para "linha forte" existe `--border-strong` #417895 (≈3,0:1)                                    |

Valores a validar por script na galeria (a confirmação numérica exata será gerada na
Etapa F a partir de `tokens.css`); a regra qualitativa vale desde já: **nunca texto
branco sobre ciano nem sobre vermelho**; danger como texto pequeno usa a variação clara.

### 5.3 Variações semânticas previstas (por token de cor)

Para cada cor da paleta, o `tokens.css` define variações derivadas (nome
`--ds-<papel>-<estado>`), especificadas aqui como DIRETRIZ (valores exatos fechados na
Etapa B, com validação de contraste por script):

- **hover** — clarear ~8–12% (ex.: `--ds-primary-hover` ≈ #33E1F3);
- **active** — escurecer ~10% (ex.: `--ds-primary-active` ≈ #00B7CC);
- **focus** — o próprio token em anel (2px, `--ds-focus-ring`), nunca remover outline;
- **selected** — fundo `--ds-surface-raised` + borda/indicador do token (não inundar de cor);
- **disabled** — opacidade 0,45 + `--ds-text-disabled` (cinza-azulado derivado de muted) + cursor not-allowed, sem alterar a cor de fundo base;
- **loading** — spinner `Loader2` na cor do token, sem pulsar o conteúdo (respeitar reduced-motion);
- **warning** — **derivar** do accent (ouro) com borda/texto próprio (`--ds-warning` ≈ #FFC400, `--ds-warning-bg` = accent a 12% sobre card): a paleta não traz laranja separado, warning é papel do ouro;
- **error** — `--ds-error` = danger #FF183B (fundo/borda) + `--ds-error-text` = derivação clara tipo #FF5770 (regra do legado);
- **success** — `--ds-success` #20D69B + `--ds-success-bg` = token a 12–15% sobre card.

**Independência esportiva (regra explícita):** cores de **equipes** (`teamColor` dos
slots/resolvers), **pneus** (S/M/H/I/W — vermelho/amarelo/branco/verde/azul oficiais),
**bandeiras de corrida** (amarelo/verde/xadrez/vermelho/SC) e **estados esportivos de
radar** (VERDE/AMARELO/VERMELHO) **NÃO são substituídas pela paleta do DS**. Elas
continuam com seus valores atuais, centralizadas na Etapa D em
`src/design-system/sportColors.ts` (CRIAR) apenas para organização — valores idênticos,
nenhuma mudança visual.

---

## PARTE 6 — PLANO DE EXECUÇÃO DAS ETAPAS B–F

### 6.1 Etapa B — Tokens centralizados (`--ds-*`)

- **Criar:** `src/design-system/tokens.css` (custom properties HSL namespace `--ds-*`,
  paleta da §5 + variações semânticas + escala tipográfica `--ds-font-*`/`--ds-size-*`),
  `src/design-system/tokens.ts` (fonte única tipada, pares {token, valor, contraste}),
  `src/design-system/sportColors.ts` (CRIAR nesta etapa já, com valores esportivos idênticos).
- **Modificar:** `src/main.css` — APENAS acrescentar `@import './design-system/tokens.css'`
  no fim do arquivo (nada dos 1.696 linhas existentes é reescrito);
  `tailwind.config.ts` — estender `theme.extend.colors` com aliases `ds-*`
  (`ds-bg`, `ds-surface`, `ds-surface-raised`, `ds-border`, `ds-border-strong`,
  `ds-primary`, `ds-accent`, `ds-success`, `ds-danger`, `ds-error-text`, `ds-text`,
  `ds-text-muted`, `ds-info`, `ds-special`), sem remover as cores legadas.
- **Não modificar:** nenhum componente; nenhum serviço; valores legados `:root`.
- **Verificação:** `vite build` + `oxlint` + suíte canário (`npm test` completo) +
  script de contraste sobre tokens.css.
- **Riscos:** duplicação de valores legado/DS divergirem (mitigado por: tokens.ts como
  fonte única e revisão cruzada); especificidade CSS do `@import` no fim.
- **Rollback:** 1 commit isolado → `git revert` do commit de tokens remove o import e os
  aliases sem tocar telas (nenhum componente usa `ds-*` ainda).

### 6.2 Etapa C — Componentes básicos (`src/components/ds/`)

- **Criar:** `src/components/ds/` com os ~20 itens classificados ADAPTAR/CRIAR na PARTE 2
  (PageHeader, SectionHeader, Breadcrumb, ContextSidebar, NavigationTabs, SessionStepper,
  ResponsiveContainer, IconButton, SearchInput, FilterBar, FormField wrapper, MetricCard,
  StatCard, AttributeBar, StatusBadge, EmptyState, ErrorState, LoadingState,
  DisabledState, RecoverableState, ConfirmationDialog).
- **Modificar (grupo a grupo, um commit por grupo):** telas que hoje usam o CSS solto
  correspondente (`.page-header`, `.summary-card`, `.filter-chips`, `.empty-result`,
  `.career-wizard-stepper`), `BaseNavTabs.tsx` (`bg-rose-500` → token), migração
  de chamadas `use-toast` → sonner (modais offline, admin tuning, OfflineCareerPage) por
  último dentro da etapa.
- **Não modificar:** services, resolvers, motor de corrida, PocketBase.
- **Verificação:** build + lint + canário completo + navegação manual dos grupos
  migrados nos 5 viewports + contraste AA.
- **Riscos:** seletores `[class*='…']` dos hacks MOBILE-VIEWPORT-01 quebrarem com
  renomeação de classes (mitigar: inventariar cada seletor antes e manter os hacks);
  regressão de contraste em telas migradas (mitigar: checklist da galeria); toast
  duplicado durante a transição (aceito, com remoção total no fim).
- **Rollback:** um commit por grupo de telas → `git revert` do grupo; os componentes
  `ds/` novos são aditivos e podem permanecer sem usuários.

### 6.3 Etapa D — Componentes esportivos

- **Modificar (pele apenas, 1:1 hex→token):** GridLineupControls (avatares),
  RaceGridView + GridPresentationView + OfficialGridPage + RaceGridHomologatedPanel,
  CircuitLiveMap, LiveStrategyPanel, StrategyEditorPanel + useStrategyEditor,
  RaceStrategyConfigurator, StintEngineeringAnalysisPanel, InteractivePitStopModal,
  SaveStatusIndicator, SessionSaveOverlay.
- **Não modificar:** props/interfaces (PARTE 3), services, resolvers,
  `TYRE_COMPOUND_IMAGES`, regras de fallback, acumuladores, motor.
- **Verificação:** para cada componente tocado, suíte gate antes/depois:
  grid-visual, session-save-ux, tyre-box/tyre-sync/starting-tyre-id/tyre-plan-id,
  race-red-01, race-classification-90pct, result-authority, race-live-01b; confira na
  galeria com fixtures.
- **Riscos:** trocar cor de composto/bandeira por token do DS por engano (mitigado:
  regra da §5.3 + sportColors.ts); regressão no grid visual mobile (mitigada pela
  suíte grid-visual); erro de contraste em badges sobre superfícies novas.
- **Rollback:** commit por componente (ou par de componentes correlatos) → `git revert`;
  suítes de pneu/grid rodando antes/depois garantem que o revert restaurou o estado.

### 6.4 Etapa E — Galeria do Design System

- **Criar:** `src/pages/DesignSystemGalleryPage.tsx` (+ subcomponentes de seção se
  passar de ~400 linhas), fixtures estáticas em `src/data/designSystemFixtures.ts`
  (pilotos/equipes/circuitos fictícios — **sem PocketBase**, sem dados reais),
  rota `/qa/design-system` em `src/App.tsx` (fora do Layout, `ProtectedRoute requireAdmin`).
- **Modificar:** apenas `src/App.tsx` (a rota) — mais nada.
- **Conteúdo:** todas as seções da PARTE 2 (primitivos, básicos, modais/overlays,
  toasts, skeletons, save indicators) + esportivos da PARTE 3 + tabela de contraste
  da §5.2 gerada por script + estados semânticos (hover/active/focus/selected/disabled/
  loading/warning/error/success).
- **Verificação:** build + lint + navegação da rota com usuário admin (login real no
  preview) + validação de que nenhuma requisição PocketBase parte da página (DevTools).
- **Riscos:** fixture acidentalmente consumindo service real (mitigar: fixtures puras,
  lint de import); rota exposta sem auth (mitigar: `requireAdmin`).
- **Rollback:** commit isolado → `git revert` remove rota+página+fixtures.

### 6.5 Etapa F — Homologação

- **Executar:** checklist da §4.3 completa (viewports, contraste, teclado, reduced-motion,
  dvh, gates de suíte) contra a galeria e contra as telas migradas nas Etapas C/D;
  registro de evidências (screenshots por viewport no PR de homologação).
- **Modificar:** nada, salvo correções pontuais de contraste/ARIA descobertas, cada uma
  com commit próprio + suíte gate.
- **Verificação:** todas as suítes gate verdes + checklist assinado.
- **Riscos:** descoberta de violação AA tardia (mitigar: script de contraste desde a
  Etapa B); comportamento mobile divergente (mitigar: 390×844 e 360×800 em todo ciclo).
- **Rollback:** correções são commits individuais e reversíveis; se a homologação
  reprovar um grupo inteiro, `git revert` do commit do grupo (Etapas C/D) e re-homologar.

### 6.6 Pendências registradas (NÃO executar nesta etapa)

1. **Lazy loading/code-splitting** por rota — mudança de entrega; registrar.
2. **Unificação de base de assets** (`raw.githubusercontent` → sprites do backend) em
   driverResolver/lib/assets.ts — mexe em runtime; fora do escopo.
3. **Manifest:** `package.json` ainda `skip-react-template` v0.0.7 — atualizar nome/
   versão é mudança de manifesto (a versão do app em si vive em `src/config/version.ts`
   0.0.823 e não precisa mudar).
4. **Duplicatas de pneus** em `src/assets/pneus/` em português (Chuva/Duros/…) sem
   referência confirmada — verificar antes de remover.
5. **Deprecação final do radix-toast** (remoção de `use-toast`/`ui/toaster` do kit) só
   depois de todos os grupos migrados na Etapa C.

---

## PARTE 7 — FECHAMENTO (itens 1–17 do pedido)

1. **Versão inicial:** relatório v0.0.6 (commit anterior, package.json 0.0.6) — primeira
   auditoria parcial. **Versão final:** **0.0.8** (este documento), versão intermédia
   0.0.7 já registrada neste arquivo.
2. **Commit de referência:** `b0e5018c792327202f6cafdc708da532a483d086` (main) — base de
   rollback de todas as etapas seguintes.
3. **Diagnóstico:** PARTE 1 (stack, Tailwind/CSS, tipografia, rotas, modais, feedback,
   assets, acoplamento) — estado real verificado por leitura de código nesta etapa.
4. **Arquivos de componentes:** inventário completo na PARTE 2 com classificação
   REAPROVEITAR/ADAPTAR/CRIAR e dependências de negócio.
5. **Componentes esportivos homologados:** PARTE 3 com arquivos, contratos/props e
   estratégia de preservação (pele apenas; suítes gate antes/depois).
6. **Tokens previstos:** `--ds-*` conforme §5.1/5.3; arquivos `src/design-system/
tokens.css`, `tokens.ts`, `sportColors.ts`; aliases Tailwind `ds-*`.
7. **Endereço previsto da galeria:** `/qa/design-system` (rota fora do Layout, restrita
   a dev/admin via `ProtectedRoute requireAdmin`, fixtures estáticas).
8. **Evidências previstas:** screenshots por viewport (1440/1920/768/390/360), tabela
   de contraste AA gerada por script, logs das suítes gate antes/depois de cada toque.
9. **Riscos:** PARTE 1 §14 consolidada com PARTE 6 (riscos por etapa).
10. **Pendências:** §6.6 (5 itens registrados, nenhum executado).
11. **Rollback:** procedimento por etapa na PARTE 6 (1 commit por unidade de mudança,
    `git revert`, tokens legados preservados até homologação completa).
12. **Declaração de não-alteração de lógica:** nesta etapa NENHUM arquivo de código,
    componente, estilo, migration, asset ou backend foi criado, modificado ou apagado —
    a única alteração do commit é este documento. Nas etapas seguintes permanecem vetados:
    motor de corrida/classificação, regras esportivas/financeiras, mercado, contratos,
    P&D, desgaste, academia, pontuação, homologação esportiva, persistência, idempotência,
    recibos, acumuladores, coleções/schemas/migrations do PocketBase e controles de acesso.
13. **Paleta aprovada e contraste:** PARTE 5 (mapeamento, validação por par, variações
    semânticas, regra de independência esportiva).
14. **Mapeamento QA:** PARTE 4 (rotas dev/QA existentes, suítes por cobertura, checklist
    de homologação da galeria).
15. **Plano de execução B–F:** PARTE 6 (arquivos-alvo, riscos, rollback por etapa).
16. **Classificação REAPROVEITAR/ADAPTAR/CRIAR:** PARTE 2 (todas as tabelas).
17. **Contratos dos esportivos:** PARTE 3 (props/tipos por componente e módulo `sportColors.ts`).

---

### Riscos globais para mudanças de estilo (consolidados da v0.0.7, válidos)

1. **main.css monólito por página** — mudança em tokens `:root` ou classes compartilhadas (`.page-header`, `.catalog-card`, `.mini-stats`) repica em todas as telas.
2. **Overrides `!important` com seletores por atributo** (`[class*='max-h-[94vh]']`, `[class*='min-h-screen']`) — renomear classes quebra silenciosamente os hacks de viewport.
3. **Scrollbar global `*`** + `apx-scroll-*` acoplados a `alwaysVisibleScrollbar.ts`.
4. **Cores hardcoded** fora de tokens: `bg-rose-500` (BaseNavTabs), hex/rgb em `COMPOUND_BAR_COLOR`/`COMPOUND_ACCENT`, recharts, modais.
5. **Dois sistemas de toast.**
6. **Hacks dvh (MOBILE-VIEWPORT-01)** — reescrever alturas sem preservar `dvh` reabre o bug de tela preta no mobile.
7. **URLs remotas** (`raw.githubusercontent` em driverResolver/lib/assets.ts) — mudança de base afeta telas inteiras.
