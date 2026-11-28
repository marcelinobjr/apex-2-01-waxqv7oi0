# APEX GP Manager 2.0 — Etapa C: Componentes Básicos do Design System (APEX-REDESIGN-00C)

> Status: **concluída (C2–C4)** · Data: 2026-11-28 · Anterior: `docs/redesign/etapa-b-tokens.md` (v0.0.9)
> Este documento consolida as subetapas C2, C3 e C4, executadas em commits isolados na
> cópia Skip Cloud (sem sincronização com o GitHub oficial — ver `REDESIGN-00-FUNDACAO.md`).

---

## 1. Identificação e versões

| Item             | Valor                                                                                                                                           |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Etapa            | C — Componentes Básicos (`APEX-REDESIGN-00C`, subetapas C2, C3 e C4)                                                                            |
| Versão inicial   | `0.0.9` (fim da Etapa B, commit `3655e02`)                                                                                                      |
| Versão final     | `0.0.16` (a plataforma bumpa `package.json` automaticamente a cada commit — arquivo gerenciado pela cópia Skip Cloud, não editável pelo agente) |
| Commits da etapa | `2dedb80` (C2 — fundações), `5d5712d` (C3 — cards/indicadores/tabela), `7699641` (C4 — feedback/estados/modais + barrel)                        |
| Área de código   | exclusivamente `src/components/ds/` (+ `src/pages/qa/` e `src/App.tsx` na demonstração — registro na Etapa E, seção 6 deste documento)          |

## 2. Componentes: reaproveitados, adaptados e criados

Conforme a classificação da Etapa A (PARTE 2 de `etapa-a-auditoria.md`), a Etapa C
**não reescreveu nenhum primitivo shadcn** (`src/components/ui/*` permanece canônico e
intocado). Os componentes em `src/components/ds/` são **wrappers/adições
apresentacionais** sobre o kit shadcn — nunca o substituem, nunca calculam negócio.

### 2.1 Reaproveitados (sem novo arquivo)

| Item                | Fonte                           | Observação                                                                                                                                                          |
| ------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kit shadcn completo | `src/components/ui/*`           | Button, Dialog/AlertDialog, Tabs, Tooltip, Skeleton, Form etc. — usados por baixo dos wrappers                                                                      |
| Skeleton            | `ui/skeleton`                   | Presets de `DsSkeleton*` e `LoadingState` compõem sobre ele                                                                                                         |
| Toast               | **sonner** (decisão da Etapa A) | `DsToast` é apenas helper tipado de chamadas (`tone` → `toast.success/error/…`); radix-toast (`use-toast`) permanece nas telas legadas até a migração por grupo     |
| Drawer              | `vaul` (kit)                    | `DsDrawer` encapsula com trigger/close e `side` tipado                                                                                                              |
| `SessionStepper`    | —                               | Não criado: a auditoria A o achou só como CSS `.career-wizard-stepper` do wizard de carreira; genericizar sem tocar o fluxo fica para o Grupo 01 (APEX-REDESIGN-01) |

### 2.2 Criados/adaptados (arquivos de `src/components/ds/`)

**C2 — fundações** (`2dedb80`):

| Componente                  | Origem (Etapa A)                       | Nota de contrato                                                                                                                   |
| --------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `PageHeader`                | CSS `.page-header` (ADAPTAR)           | `eyebrow/title/description/actions`; prop `title` exigiu `Omit<HTMLAttributes,'title'>` ao estender                                |
| `SectionHeader`             | padrão de seção (ADAPTAR)              | `title/description/action`                                                                                                         |
| `Breadcrumb`                | não existia (CRIAR)                    | itens tipados + `aria-label="Trilha de navegação"`, último item `aria-current="page"`                                              |
| `NavigationTabs`            | `BaseNavTabs` (ADAPTAR)                | abas controladas sobre shadcn Tabs; substitui o `bg-rose-500` hardcoded por tokens                                                 |
| `ResponsiveContainer`       | CSS `.apx-page`/`.apx-cards` (ADAPTAR) | encapsula a camada `apx-*` sem tocar `alwaysVisibleScrollbar.ts`                                                                   |
| `ContextSidebar`            | não existia (CRIAR)                    | seções/itens + modo `static`/`drawer`; `aria-current` no item ativo                                                                |
| `DsButton` / `DsIconButton` | `ui/button` (ADAPTAR)                  | variantes semanticamente nomeadas (primary/secondary/outline/tertiary/success/destructive/link); `DsIconButton` exige `aria-label` |
| `SearchInput`               | toolbar do `CatalogPage` (ADAPTAR)     | input com limpar + `aria-label`; `type="search"`                                                                                   |
| `FilterBar` / `FilterChip`  | CSS `.filter-chips` (ADAPTAR)          | chips removíveis com `aria-label` por chip                                                                                         |
| `DsFormField`               | `ui/form` (ADAPTAR)                    | wrapper label/hint/error sobre react-hook-form                                                                                     |

**C3 — cards, indicadores e tabela** (`5d5712d`):

| Componente                                   | Origem (Etapa A)                                    | Nota de contrato                                                                                                                                 |
| -------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DsCard` (+ Header/Body/Footer, `accentTop`) | `ui/card` (ADAPTAR)                                 | `accentTop` usa o ciano de marca; nunca estende `title` sem `Omit`                                                                               |
| `MetricCard` / `StatCard`                    | CSS `.summary-card`/`.mini-stats` (ADAPTAR)         | KPI com delta direcional e `valueTone`; só apresentação                                                                                          |
| `DsProgressBar` / `AttributeBar`             | barras inline de Driver/TeamTechnicalCard (ADAPTAR) | valores vêm de services — o componente só renderiza (0–100, `tone`)                                                                              |
| `StatusBadge`                                | `Badge` com paleta inline (ADAPTAR)                 | status semântico fixo (`success/info/warning/error/neutral/special`)                                                                             |
| `DsTooltip` (+ Provider/Trigger)             | `ui/tooltip` (ADAPTAR)                              | reexporta com defaults do DS                                                                                                                     |
| `DsDataTable`                                | `ui/table` (ADAPTAR)                                | colunas tipadas + `align` + `density` + `caption` + linha destacada (`highlightedRowKey`); sem ordenação/filtro próprios (sem lógica de negócio) |

**C4 — feedback, estados e modais** (`7699641`):

| Componente                                     | Origem (Etapa A)                                         | Nota de contrato                                                            |
| ---------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------- |
| `DsAlert`                                      | `ui/alert` (ADAPTAR)                                     | variantes info/success/warning/error com pares on-\* do tokens.css          |
| `DsToast`                                      | sonner (decisão A)                                       | helper tipado; **não** monta provider (o `<Sonner>` já está no App)         |
| `DsSkeletonText/Metric/TableRows`, `DsSpinner` | `ui/skeleton` (REAPROVEITAR + presets)                   | presets de carregamento; `DsSpinner` respeita reduced-motion                |
| `LoadingState`                                 | CSS `.page-loader` (ADAPTAR — sem substituir as 5 luzes) | variantes `spinner`/`skeleton`/página, `SkeletonPreset` tipado              |
| `EmptyState`                                   | CSS `.empty-result` (ADAPTAR)                            | ícone + título + descrição + ação                                           |
| `ErrorState`                                   | padrões inline (ADAPTAR)                                 | NÃO envolve `RaceLiveErrorBoundary` (telemetria é comportamento, intocada)  |
| `RecoverableState`                             | não existia como componente (CRIAR)                      | visual de recuperação com ação principal/secundária; sem ligação a services |
| `ConfirmationDialog`                           | `AlertDialog` subutilizado (ADAPTAR)                     | tone `primary`/`destructive`, `loading`, foco gerenciado pelo Radix         |
| `DsModal` (+ Trigger/Close)                    | `ui/dialog` (ADAPTAR)                                    | tamanhos sm/md/lg/xl; Escape/foco do Radix preservados                      |
| `DsDrawer` (+ Trigger/Close)                   | `vaul` (REAPROVEITAR)                                    | `side` top/right/bottom/left                                                |

Todos exportados pelo **barrel `src/components/ds/index.ts`** (único ponto de import;
nenhum consumidor importa arquivo a arquivo).

## 3. Verificações executadas

- **`run_qa` da plataforma** após cada subetapa: **oxlint (lint), `tsc` (typecheck) e
  build de produção Vite** — todos limpos em C2, C3 e C4 (cada commit só foi feito com
  o pipeline verde da sua rodada).
- Revisão de diff por commit: nenhum arquivo fora de `src/components/ds/` (e, na
  demonstração, `src/pages/qa/` + `src/App.tsx`) foi tocado.

## 4. Verificações NÃO executadas (impedimento da plataforma)

As suítes de regressão do jogo **não rodam nesta cópia Skip Cloud**: o harness é Node
puro local (`scripts/run_*_suite.mjs` via npm `test:*`, ~180 suítes sobre
`src/data/isolated*Tests.ts`) e exige **Node local/CI** — a plataforma não o executa.
Nenhum resultado PASS pode ser declarado sem execução efetiva.

- Comandos de execução externa (local/CI):
  - `npm run test:grid-visual` — render visual do grid (RaceGridView/GridPresentationView)
  - `npm run test:race-laptime` — tempos de volta
  - `npm run test:session-save-ux` — UX de save das sessões (SessionSaveOverlay/SaveStatusIndicator)
  - `npm run test:weekend-simulation` — simulação de fim de semana
- Como os componentes da Etapa C são novos e **sem consumidores nas telas do jogo**, o
  risco residual dessas suítes pendentes é nulo por construção (nada do jogo as invoca);
  elas tornam-se **gate obrigatório** a partir do primeiro grupo de telas migrado (Etapa D / APEX-REDESIGN-01).

## 5. APEX-ASSET-CANON-01 — atendida

Nenhum asset de imagem foi criado, baixado ou gerado na Etapa C: os componentes usam
**exclusivamente ícones Lucide** (`lucide-react`) e tokens de cor. A única página com
imagens (demonstração da galeria, registro na seção 6) consome os **resolvedores
canônicos** (`getDriverPortrait`, `resolveTeamEmblem`, `resolveTeamCar`,
`BRAND_ASSETS`), que apontam para o repositório oficial
`marcelinobjr/apex-gp-manager-2-0-skuogw348` — diretriz documentada em
`docs/redesign/DIRETRIZES-ASSETS.md`.

## 6. Registro da demonstração visual (rota /qa/design-system)

Por decisão expressa do usuário a "galeria" foi reduzida a **UMA página integrada** —
painel de gestão da Ferrari (`src/pages/qa/DsDemoPanelPage.tsx`, 394 linhas) com
fixtures 100% fictícias (`src/pages/qa/dsGalleryFixtures.ts`) — em vez das 8 seções
previstas na auditoria A. Pilotos canônicos da demo: `pil_0048` (Leclerc → `DRV_0047`)
e `pil_0035` (Hamilton → `DRV_0104`); emblema/carro via `team_0003`. Rota registrada
fora do Layout, ao lado das demais rotas QA (seu guard é a TAREFA 2 do encerramento,
ver `REDESIGN-00-FUNDACAO.md`). Os arquivos parciais `dsGalleryPrimitives.tsx` e
`dsGallerySectionsA.tsx` de uma tentativa anterior foram **removidos**, não consertados.

## 7. Riscos residuais

| Risco                                                                           | Prob. | Impacto | Mitigação                                                                                   |
| ------------------------------------------------------------------------------- | ----- | ------- | ------------------------------------------------------------------------------------------- |
| Uso incorreto dos wrappers (misturar namespaces legado/DS num mesmo componente) | Média | Baixo   | Regra da auditoria A: um grupo só migra para `--ds-*`/componentes `ds/` na sua etapa        |
| Prop `title` estendendo `HTMLAttributes` sem `Omit` (conflito com HTML)         | Baixa | Baixo   | Padrão já aplicado em PageHeader/SectionHeader/DsCardHeader; revisar em todo wrapper novo   |
| DsToast usado como provider (duplo montar Sonner)                               | Baixa | Baixo   | Documentado no barrel: Sonner monta uma vez no App; DsToast é só helper de chamada          |
| Componentes sem consumidores virarem código morto                               | Alta  | Baixo   | Adoção começa no APEX-REDESIGN-01 (Grupo 01); barrel centraliza e a galeria demonstra o uso |

## 8. Rollback

Um commit por subetapa (C2 `2dedb80`, C3 `5d5712d`, C4 `7699641`). Rollback de cada uma:

```bash
git revert 7699641   # remove C4 e o barrel consolidado (revert em ordem reversa se C2/C3 também)
git revert 5d5712d
git revert 2dedb80
```

Nenhum componente `ds/` é consumido por telas do jogo, portanto o revert não afeta
nenhuma página existente.

## 9. Confirmação de ausência de alteração na lógica de negócio

Declara-se que **nenhuma lógica de negócio foi alterada**: nenhum service, resolver,
engine de corrida/simulação, regra esportiva/financeira, contrato, mercado, P&D,
desgaste, academia, homologação, idempotência, recibos, acumuladores, persistência,
coleção/schema/migration do PocketBase ou mecanismo de autenticação foi criado,
modificado ou apagado. Os componentes de `src/components/ds/` são exclusivamente
apresentacionais (props in → JSX out), sem cálculo, sem escrita e sem acesso a rede;
`DsToast` apenas chama o sonner já montado. As páginas do jogo e o kit `ui/*` estão
intactos.
