# APEX-REDESIGN-00 — Etapa A: Auditoria e Plano do Design System

> Documento de auditoria (somente leitura no código da aplicação). Nenhuma linha de
> código, migration ou asset foi alterada nesta etapa. Backend Skip Cloud (PocketBase)
> permanece FORA DE ESCOPO em todas as etapas do redesign.
> Referência de versão: package.json 0.0.6. (Commit exato: capturar com `git rev-parse HEAD` antes da Etapa B — não havia shell nesta auditoria.)

---

## PARTE 1 — DIAGNÓSTICO (estado real, verificado por leitura)

### 1. Versão e commit de referência

- `package.json`: `"version": "0.0.6"`, nome interno `skip-react-template`.
- `src/config/version.ts` existe (4 linhas) com a versão exibida pelo app.
- Commit de referência: **não capturado** (sem shell). Pendência: `git rev-parse HEAD`.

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

### 4. Fontes e hierarquia tipográfica

- **Inter** = corpo; **Rajdhani** = títulos/números/métricas. Escala ad-hoc: h1 de página 48px uppercase (34px mobile), card title 22px, seção 24–32px, eyebrow 9–11px uppercase com letter-spacing 0.1–0.12em, corpo 12–14px. **Não há escala tipográfica tokenizada.**

### 5. Inventário de componentes compartilhados (`src/components/`)

- **Estruturais:** `Layout.tsx` (shell + navbar + drawer mobile + diálogo de e-mail), `ProtectedRoute.tsx` (+ AccessDeniedScreen), `BetaAccessBlockScreen.tsx` (gate de convite), `PwaInstallPrompt.tsx`, `CatalogPage.tsx` (catálogo genérico: toolbar de busca/filtros + Sheet de detalhe).
- **Career:** `GridLineupControls.tsx` (**DriverAvatar, TeamEmblemAvatar**, DriverCombobox, DriverSelectWithAvatar, DriverProfileDialog, TeamProfileDialog), `DriverTechnicalCard`, `TeamTechnicalCard`, `FiaDriverLicensingDossier`, `RookieQuotaTrackerCard`, `SponsorNegotiationPanel`, `AcademyContractModal`, `TpcSessionModal`, `CommissionerSwapDialog` (+ ErrorBoundary), `OfflineConflictResolutionModal`, `BaseNavTabs`.
- **Admin:** 11 painéis (Users, Calendars, BetaInvites, CommercialBenefits, Careers, LineupPlanner, AeroWear/EngineWear/Superlicence/RookieQuota tuning, AuditPanel, CashInjectionSection).
- **Weekend/race:** FreePracticeSessionPage, QualifyingQ1/Stage, OfficialGridPage, RaceGridView, GridPresentationView, RaceGridHomologatedPanel, CircuitBriefingPage, modais offline (GP/Sprint/Quali/Practice), WeekendSimulationModal, **InteractivePitStopModal**, RaceStrategyConfigurator, StrategyEditorPanel + `useStrategyEditor`, StintEngineeringAnalysisPanel, LiveStrategyPanel, CircuitLiveMap, **SaveStatusIndicator**, **SessionSaveOverlay**, RaceLiveErrorBoundary.
- **Season/team/roster:** SeasonRecapModal, SeasonTeamReplacementModal, painéis 2027 (propagate/repair/identity), FloorDiffuserPanel, PowerUnitsPanel, Roster2028ExecutionPanel.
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
- Persistência: `SaveStatusIndicator` (status por evento) e `SessionSaveOverlay` (bloqueio de save) — já componentizados.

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

Componentes consomem diretamente: `careerService`, `teamManagement`, `raceEngine`/`raceInteractiveModel`/`raceReplay`, `tyreBoxService`, `rookieQuotaService`, `driverMarketService`, `lineupResolver`, `feederSeriesService`, `academy*Service`, `sponsorNegotiationService`, `commissionerSwap*`, `betaAccessService`, `userAnalyticsService`, `offline*Service`, `assetsResolver`. **Nenhum componente de UI escreve em coleção diretamente** — reestilizar é seguro desde que props, tipos e fluxos de persistência (SaveStatus/SessionSaveOverlay) sejam preservados; nunca alterar assinaturas de services.

### 11. Componentes esportivos homologados (contratos a preservar)

- **Identificação:** `DriverAvatar`/`TeamEmblemAvatar` (GridLineupControls), `resolveDriverPortrait` (mapa 1:1), `resolveTeamEmblem/SmallLogo/Car/TopView`, `spriteStyle`.
- **Retratos:** driverResolver + `generatedDriverPortraitsService` (gen\_… via `rookieRegistry`).
- **Pneus:** `TYRE_COMPOUND_IMAGES`, `TyreIcon`/`COMPOUND_*` (RaceStrategyConfigurator), `selectBestAvailableTyreSet`.
- **Bandeiras:** **não há asset visual** — nacionalidade é texto + ícone lucide `Flag`.
- **Classificação/grid:** `RaceGridView`, `GridPresentationView`, `OfficialGridPage`, `RaceGridHomologatedPanel`; acumuladores em services (`seasonStandingsAccumulator`, `resultAuthorityService`).
- **Estado de sessão/integridade:** `SaveStatusIndicator`, `SessionSaveOverlay`, `WeekendStateRecoveryPanel`, `weekendStateService`, `weekendGridReconciliation`.
- **Telemetria/estratégia/stints:** `CircuitLiveMap`, `LiveStrategyPanel`, `StintEngineeringAnalysisPanel`, `StrategyEditorPanel`/`useStrategyEditor`, `RaceStrategyConfigurator`.
- **Contrato da Etapa D:** trocar apenas a pele (tokens/classes); nunca a origem de dados nem as regras de fallback de asset.

### 12. Estrutura de dev/QA para a galeria

- Rotas isoladas existentes fora do Layout: `/qa/teste-a`, `/qa/roster-4b`, `/roster-2028`, `/radar-temporada`. **A galeria do DS viverá em `/qa/design-system`**, mesmo padrão (rota solta), com fixtures estáticas próprias — sem tocar em dados reais.

### 13. Suítes de regressão existentes

- **~100 scripts npm `test:*`** orquestrando `src/data/isolated*Tests.ts` via `scripts/run_*_suite.mjs` (Node puro): corrida (RaceControl 01A–01C3, red flag, classification 90%), pneus (TyreSync/Box/StartingTyreId/PlanId/StartBug/Wear), economia (EconAudit/Balance/AiSolvency, Sponsor, Commercial, Spend), offline (Practice/Quali/Sprint/GP/Sync/Conflicts/Storage), carreira (Licensing, DriverLifecycle, Roster 2028, RookieQuota), academia, grid visual, session-save UX, qualisave perf.
- `npm test` = `scripts/test.js`; lint `oxlint src`. Gates da Etapa C/D: **session-save-ux, grid-visual, local-view, team-inventory-view, race-live 01B/02**.

### 14. Riscos de regressão para mudanças globais de estilo

1. **main.css monólito por página** — mudança em tokens `:root` ou classes compartilhadas (`.page-header`, `.catalog-card`, `.mini-stats`) reprica em todas as telas.
2. **Overrides `!important` com seletores por atributo** (`[class*='max-h-[94vh]']`, `[class*='min-h-screen']`) — renomear classes quebra silenciosamente os hacks de viewport.
3. **Scrollbar global `*`** + `apx-scroll-*` acoplados a `alwaysVisibleScrollbar.ts`.
4. **Cores hardcoded** fora de tokens: `bg-rose-500` (BaseNavTabs), hex/rgb em `COMPOUND_BAR_COLOR`/`COMPOUND_ACCENT`, recharts, modais.
5. **Dois sistemas de toast.**
6. **Hacks dvh (MOBILE-VIEWPORT-01)** — reescrever alturas sem preservar `dvh` reabre o bug de tela preta no mobile.
7. **URLs remotas** (`raw.githubusercontent` em driverResolver/lib/assets.ts) — mudança de base afeta telas inteiras.

---

## PARTE 2 — PLANO (não implementado nesta etapa)

### 2.1 Arquitetura dos tokens

- **`src/design-system/tokens.ts`** — fonte única tipada da paleta aprovada (11 variações semânticas por cor) + **`src/design-system/tokens.css`** — custom properties HSL com namespace **`--ds-*`**, importado no FIM do `main.css`, **sem sobrescrever** os tokens legados existentes.
- Mapeamento canônico (paleta aprovada → espelho dos tokens atuais):
  - Background `#0E171D` → `--ds-bg`; Surface `#101E28` → `--ds-surface` (espelha `--panel`/`--card`); Elevated `#152B36` → `--ds-surface-raised`; Border `#2D5367` → `--ds-border` (espelha `--border`/`--border-strong`); Primary `#00D9F0` → `--ds-primary` (espelha `--primary`); Accent `#FFC400` → `--ds-accent` (espelha `--gold`); Success `#20D69B` → `--ds-success`; Danger `#FF183B` → `--ds-danger` (espelha `--destructive`); Text `#EDF2F6`/`#A0B7C3` → `--ds-text`/`--ds-text-muted` (espelham `--foreground`/`--muted-foreground`); Info `#81BDF7` → `--ds-info`; Special `#BF92FF` → `--ds-special`.
  - Variações por token: `-hover`, `-active`, `-focus`, `-selected`, `-disabled`, `-loading`, `-warning`, `-error` + pares de contraste (`-foreground`) validados AA.
- **Na Etapa B nenhum valor legado muda**: a troca de valor de `--background`/`--primary` etc. acontece por grupo de telas, um commit por grupo, com suíte rodando.
- Tailwind: estender `theme.extend.colors` com prefixo `ds-*`; utilitários atuais (`bg-panel`, `text-gold`) continuam válidos na transição.
- Tipografia: tokens de escala (`--ds-font-display|numeric|body`, tamanhos, pesos, letter-spacing de eyebrow).

### 2.2 Classificação dos componentes 6.1–6.3 (nomes conceituais)

- **REAPROVEITAR** (existe; manter nome): Button, IconButton (Button `size=icon`), Input, Select, Checkbox, RadioGroup, Slider, SearchInput (Command/Combobox + toolbar do catálogo), Card, Progress, Tooltip, Toast (**→ padronizar sonner**), Alert, Skeleton, Dialog/Modal, Drawer (vaul/Sheet), AlertDialog (ConfirmationDialog), SaveStatusIndicator, SessionSaveOverlay, Avatar, Tabs, ScrollArea, Popover, DropdownMenu, Switch, Collapsible, Label, Form/FormField.
- **ADAPTAR** (existe como CSS/caso isolado → virar componente em `src/components/ds/`): PageHeader (`.page-header`), SectionHeader, NavigationTabs (`BaseNavTabs` + Tabs), SessionStepper (`.career-wizard-stepper`), ResponsiveContainer (`.apx-page`), FilterBar (`.filter-chips`), MetricCard/StatCard (`.summary-card`/`.mini-stats`), AttributeBar (barras inline de Driver/TeamTechnicalCard), StatusBadge (Badge espalhado), RankingTable (tabelas inline de RaceGrid/OfficialGrid/Season), DataTable (ui/table), EmptyState (`.empty-result`), LoadingState (`.page-loader`), RecoverableState (padrões OfflineConflictResolution/WeekendStateRecovery), ConfirmationDialog (diálogos ad-hoc → AlertDialog).
- **CRIAR** (não existe): Breadcrumb, ContextSidebar (só há navbar + drawer), ErrorState, DisabledState, **Galeria** (`DesignSystemGalleryPage`) com fixtures.

### 2.3 Estratégia por etapa

- **B — tokens:** criar `src/design-system/tokens.css` + `tokens.ts`; importar CSS; estender tailwind.config com aliases `ds-*` (sem mudar valores existentes); nenhum componente muda. Verificação: build + contraste AA.
- **C — básicos:** criar `src/components/ds/` (PageHeader, SectionHeader, Breadcrumb, ContextSidebar, NavigationTabs, SessionStepper, ResponsiveContainer, IconButton, SearchInput, FilterBar, FormField, MetricCard, StatCard, AttributeBar, StatusBadge, EmptyState, ErrorState, LoadingState, DisabledState, RecoverableState); consolidar toast no sonner. Adoção grupo a grupo, não em massa.
- **D — esportivos:** mapear DriverAvatar/TeamEmblemAvatar/TyreIcon/RaceGrid/LiveStrategy para tokens `ds-*` **via classes/estilos apenas**, preservando props, resolvers e contratos (§11). Suítes obrigatórias por toque: session-save-ux, grid-visual, tyre-\*, race-live.
- **E — galeria:** rota `/qa/design-system` (fora do Layout) com **fixtures estáticas** (pilotos/equipes fictícios, sem PocketBase), organizada por seção 6.1–6.3.
- **F — homologação:** viewports 1440×900, 1920×1080, 768×1024, 390×844, 360×800; contraste AA; navegação por teclado (Radix já cobre os primitivos); checklist reduced-motion (`motion-safe/reduce`) e `dvh`.

### 2.4 Arquivos-alvo (próximas etapas)

- **Criar:** `src/design-system/tokens.css`, `src/design-system/tokens.ts`, `src/components/ds/*` (≈20 componentes), `src/pages/DesignSystemGalleryPage.tsx`, rota em `src/App.tsx`.
- **Modificar (incremental, por grupo de telas):** `src/main.css` (só acréscimos no fim; exclusão só quando a última página usuária for reformulada), `tailwind.config.ts` (aliases `ds-*`), `src/components/career/BaseNavTabs.tsx` (`bg-rose-500` → token), componentes da §5 conforme cada grupo.
- **Não modificar:** `src/services/`, `src/data/` (catálogos/resolvers), `pocketbase/`, tipos do motor esportivo.

### 2.5 Riscos e rollback

- Tokens novos com namespace `--ds-*`, nunca reescrever tokens legados de uma vez; um grupo de telas por commit.
- Inventariar cada seletor `[class*='…']` antes de renomear classes; manter hacks até a migração total.
- Migrar sonner primeiro; remover `use-toast` por último, grupo a grupo.
- Substituição 1:1 hex→token nos esportivos, com suítes tyre/race antes/depois.
- **Rollback:** cada etapa = 1 commit isolado e reversível (`git revert`); tokens legados preservados até a homologação completa; `npm test` + session-save/grid-visual como gate.

### 2.6 Pendências registradas (NÃO executar)

1. **Lazy loading/code-splitting** por rota — mudança de entrega; registrar.
2. **Unificação de base de assets** (`raw.githubusercontent` → sprites do backend) em driverResolver/lib/assets.ts — mexe em runtime; fora do escopo.
3. **Manifest:** `package.json` ainda `skip-react-template` v0.0.6 — atualizar nome/versão é mudança de manifesto.
4. **Duplicatas de pneus** em `src/assets/pneus/` em português (Chuva/Duros/…) sem referência confirmada — verificar antes de remover.
