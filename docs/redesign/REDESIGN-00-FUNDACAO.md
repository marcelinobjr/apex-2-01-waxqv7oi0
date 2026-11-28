# APEX GP Manager 2.0 — REDESIGN-00: Fundação do Design System (Consolidado Final)

> Status: **encerrado** · Data: 2026-11-28 · Versões: inicial `0.0.8` → final `0.0.16`
> (fim das Etapas A–F da fundação; `package.json` versionado automaticamente pela
> cópia Skip Cloud a cada commit)
> Anteriores: `etapa-a-auditoria.md` (v0.0.8) · `etapa-b-tokens.md` (v0.0.9,
> commit `3655e02`) · `etapa-c-componentes.md` (commits `2dedb80`, `5d5712d`,
> `7699641`)

---

## 1. Identificação

- **Projeto:** APEX GP Manager 2.0 (React 19 + Vite 8 + TypeScript 6 + Tailwind 3.4.19
  - shadcn/ui + Radix + Lucide + sonner + vaul)
- **Tarefa:** APEX-REDESIGN-00 — fundação do Design System (auditoria, tokens,
  componentes, inventário esportivo, demonstração, encerramento)
- **Próximo passo:** APEX-REDESIGN-01 — adaptação do **Grupo 01: Entrada e Carreiras**
  (não iniciado; nenhum arquivo do grupo foi tocado nesta fundação)

## 2. Versões e commits

### 2.1 Linhagem interna da cópia Skip Cloud (v0.0.x)

| Etapa | Commit    | Versão | Escopo                                                                  |
| ----- | --------- | ------ | ----------------------------------------------------------------------- |
| A     | —         | 0.0.8  | Auditoria e plano (relatório `etapa-a-auditoria.md`)                    |
| B     | `3655e02` | 0.0.9  | Tokens `--ds-*` (`tokens.css` + espelho `tokens.ts` + `sportColors.ts`) |
| C2    | `2dedb80` | —      | Fundações (PageHeader, NavigationTabs, DsButton, form…)                 |
| C3    | `5d5712d` | —      | Cards, indicadores, tabela (DsCard, MetricCard, DsDataTable…)           |
| C4    | `7699641` | —      | Feedback, estados, modais (DsAlert, LoadingState, DsModal…) + barrel    |
| D     | (este)    | —      | **Exclusivamente documental** (`etapa-d-esportivos.md`)                 |
| E     | (este)    | —      | Página demonstrativa `/qa/design-system` + guard dev (TAREFA 2)         |
| F     | (este)    | —      | Encerramento (este consolidado)                                         |

> As versões intermediárias de cada commit interno (0.0.10–0.0.15) são bumpadas pela
> plataforma; o mapeamento commit↔etapa acima é o registro canônico desta fundação.

### 2.2 Aviso de linhagem — GitHub oficial NÃO sincronizado

Este ambiente é a **cópia Skip Cloud** do projeto e **não possui sincronização** com o
repositório oficial `marcelinobjr/apex-gp-manager-2-0-skuogw348`:

- os commits/versões `v0.0.x` citados aqui são **internos da cópia**;
- a `v0.0.19` existente no `package.json` do repo oficial é **outra linhagem**;
- **nenhuma sincronização, push ou force push para o repo oficial será feita sem
  autorização expressa do proprietário (MBJ)**;
- divergências de histórico/versão entre a cópia e o repo oficial são, portanto,
  **esperadas** e não constituem erro.

## 3. Entregas da fundação

### 3.1 Etapa A — Auditoria (v0.0.8)

Auditoria completa de UI/UX, paleta, tipografia, responsividade, acessibilidade e
mapa CRIAR/ADAPTAR/PRESERVAR (PARTE 2), registrada em `etapa-a-auditoria.md`.
Decisões estruturantes: toast fica no **sonner**; componentes do DS vivem em
`src/components/ds/` como **wrappers apresentacionais** sobre o kit shadcn — nunca o
substituem, nunca calculam negócio; adoção progressiva por grupo de telas.

### 3.2 Etapa B — Tokens visuais (v0.0.9, commit `3655e02`)

- `src/design-system/tokens.css` — tokens `--ds-*` **aditivos** (import no FIM do
  `main.css`; `:root` legado preservado — sem duas fontes de verdade, os aliases
  apontam para os mesmos valores);
- `src/design-system/tokens.ts` — espelho TS (hex canônico da prancha APEX_17/17.16)
  para SVG/recharts/estilo inline e para a galeria;
- `src/design-system/sportColors.ts` — cores esportivas (pneus, bandeiras, setores)
  centralizadas **sem religar componentes** nesta etapa (restrição de escopo);
- normalização das 5 micro-derivações cromáticas restantes é de rótulo (renderização
  idêntica) e fica para a execução da Etapa F, grupo a grupo;
- diretriz **APEX-ASSET-CANON-01** registrada em `DIRETRIZES-ASSETS.md`.

### 3.3 Etapa C — Componentes (commits `2dedb80`, `5d5712d`, `7699641`)

34 componentes apresentacionais em `src/components/ds/` sobre o kit shadcn, em três
subetapas (C2 fundações, C3 cards/tabela, C4 feedback/estados/modais), todos
exportados pelo **barrel `src/components/ds/index.ts`**. Detalhes de contratos,
origem (CRIAR/ADAPTAR/REAPROVEITAR), verificações e rollback:
`etapa-c-componentes.md`. `SessionStepper` não foi criado (existe só como CSS do
wizard de carreira) — decisão de criar vs. adaptar é do Grupo 01 (APEX-REDESIGN-01).

### 3.4 Etapa D — Inventário esportivo (documental, este commit)

Inventário 1:1 dos componentes esportivos existentes que serão **reutilizados** no
redesign (identificação equipes/pilotos, retratos, emblemas, classificações, pneus,
bandeiras, telemetria, stints, grid de largada, esteira de sessões,
integridade/desgaste, `SaveStatusIndicator`, `SessionSaveOverlay`) e a estratégia de
adaptação visual por grupo futuro: `etapa-d-esportivos.md`. **Nenhum arquivo de
`src/` foi modificado** nesta etapa.

### 3.5 Etapa E — Demonstração visual `/qa/design-system`

- `src/pages/qa/DsDemoPanelPage.tsx` — painel de gestão da **Ferrari**, dados 100%
  fictícios (`dsGalleryFixtures.ts`), layout das pranchas dos grupos 02 e 17 usado
  **apenas como referência visual**; demonstra PageHeader, NavigationTabs,
  ContextSidebar (static+drawer), MetricCard, DsCard, DsDataTable, AttributeBar,
  DsProgressBar, StatusBadge, DsButton (todos os estados) e ConfirmationDialog.
- Pilotos canônicos da demo: `pil_0048` (Leclerc → `DRV_0047`) e `pil_0035`
  (Hamilton → `DRV_0104`); emblema/carro via `team_0003` (equipe/emblema 0011);
  logotipo APEX via `BRAND_ASSETS['marca-logo']`.
- Rota registrada em `src/App.tsx` fora do Layout, ao lado de `/qa/teste-a` e
  `/qa/roster-4b`. **Guard (TAREFA 2):** envolta em `<ProtectedRoute requireAdmin>`
  — o mecanismo administrativo **já existente** (mesmo guard de `/admin/*`), sem
  criar autenticação nova; as demais rotas QA e o sistema de auth permanecem iguais.

### 3.6 Etapa F — Encerramento

Este consolidado + revisão final do diff + verificação de ausência de alteração em
páginas do jogo/motores/regras/persistência/PocketBase (seção 8).

## 4. Inventário de componentes (fim da fundação)

- **Design System (`src/components/ds/`, 34 + barrel):** PageHeader, SectionHeader,
  Breadcrumb, NavigationTabs, ResponsiveContainer, ContextSidebar, DsButton,
  DsIconButton, SearchInput, FilterBar, DsFormField, DsCard (+Header/Body/Footer),
  MetricCard, StatCard, DsProgressBar, AttributeBar, StatusBadge, DsTooltip (+Provider/
  Trigger), DsDataTable, DsAlert, DsToast, DsSkeletonText/Metric/TableRows, DsSpinner,
  LoadingState, EmptyState, ErrorState, RecoverableState, ConfirmationDialog, DsModal
  (+Trigger/Close), DsDrawer (+Trigger/Close).
- **Tokens (`src/design-system/`):** `tokens.css` (--ds-\*), `tokens.ts` (DS_COLOR,
  DS_STATE, DS_TYPE, DS_SPACE, DS_RADIUS, DS_CONTROL, DS_BORDER_WIDTH, SPORT_COLOR),
  `sportColors.ts`.
- **Demonstração (`src/pages/qa/`):** `DsDemoPanelPage.tsx` + `dsGalleryFixtures.ts`.
- **Kit shadcn (`src/components/ui/`):** intocado — fonte canônica sob os wrappers.

## 5. Arquivos criados/alterados pela fundação

| Área                 | Arquivos                                                                                                                                                                | Etapa  |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `src/design-system/` | `tokens.css`, `tokens.ts`, `sportColors.ts` (novos)                                                                                                                     | B      |
| `src/components/ds/` | 34 componentes + `index.ts` (novos)                                                                                                                                     | C2–C4  |
| `src/pages/qa/`      | `DsDemoPanelPage.tsx`, `dsGalleryFixtures.ts` (novos)                                                                                                                   | E      |
| `src/App.tsx`        | import de `DsGalleryPage` + rota `/qa/design-system` + guard `requireAdmin` (únicas linhas alteradas no arquivo)                                                        | E/enc. |
| `docs/redesign/`     | `DIRETRIZES-ASSETS.md`, `etapa-a-auditoria.md`, `etapa-b-tokens.md`, `etapa-c-componentes.md` (novos), `etapa-d-esportivos.md` (novo), `REDESIGN-00-FUNDACAO.md` (novo) | A–F    |

## 6. Galeria (endereço, conteúdo, guard)

- **Endereço:** `/qa/design-system` (fora do Layout, sem sidebar/header do app).
- **Guard:** `ProtectedRoute` com `requireAdmin` — exige login + papel `admin`
  (mesmo mecanismo de `/admin/*`); sem convite beta exigido de forma diferente das
  rotas admin existentes. Rotas `/qa/teste-a` e `/qa/roster-4b` permanecem **sem
  alteração** (sem guard, como sempre foram).
- **Conteúdo:** painel Ferrari demonstrativo (fixtures fictícias, assets canônicos),
  ver seção 3.5.

## 7. Verificações (executadas × pendentes)

### 7.1 Executadas (plataforma)

- **`run_qa` após cada subetapa e no encerramento:** **lint (oxlint), typecheck
  (`tsc`) e build de produção (Vite)** — limpos.
- Revisão de diff por commit: nada fora de `src/design-system/`, `src/components/ds/`,
  `src/pages/qa/`, `src/App.tsx` (3 linhas) e `docs/redesign/`.

### 7.2 Pendentes — suítes `test:*` (impedimento da plataforma)

As suítes de regressão do jogo **não executam nesta cópia Skip Cloud** (exigem
**Node local/CI**). Nenhum PASS pode ser declarado sem execução efetiva. Procedimento
de execução externa (repositório, com `node` instalado):

```bash
npm install
npm run test:grid-visual         # run_grid_visual_suite.mjs   — grid de largada
npm run test:race-laptime        # run_race_laptime_suite.mjs  — tempos de volta
npm run test:session-save-ux     # run_session_save_ux_suite.mjs — UX de save das sessões
npm run test:weekend-simulation  # run_weekend_simulation_suite.mjs — simulação de fim de semana
```

Estas quatro suítes são o **gate obrigatório** de cada grupo de telas do redesign a
partir do APEX-REDESIGN-01, mais as suítes específicas das telas tocadas (ver
`etapa-d-esportivos.md` §§5–11). Como a fundação **não alterou nenhum arquivo
consumido pelo jogo**, o risco das suítes pendentes é nulo por construção; elas
validam o estado pré-existente e ganham função de gate nos grupos futuros.

## 8. Confirmação de preservação da lógica funcional

Declara-se, após revisão do diff completo da fundação: **nenhuma lógica funcional foi
alterada**. Intactos: motores esportivo e financeiro (race engines, estratégia, pneus,
desgaste, aero, PU), regras e regulamentos, contratos e mercado, P&D, academia,
homologação, idempotência, recibos, acumuladores, serviços, resolvers, persistência,
todas as coleções/schemas/migrations do PocketBase, o sistema de autenticação
(`AuthContext`, `ProtectedRoute` sem mudança de comportamento — apenas **uso** do
guard existente na nova rota) e todas as páginas existentes do jogo. As únicas
mudanças em código de aplicação foram **aditivas** (novos arquivos + 3 linhas em
`App.tsx`).

## 9. APEX-ASSET-CANON-01 — confirmada

Nenhuma imagem de IA, PPT ou fonte externa entrou no projeto. Toda imagem da
fundação (galeria) vem dos resolvedores canônicos (`getDriverPortrait`,
`resolveTeamEmblem`, `resolveTeamCar`, `BRAND_ASSETS`), que apontam ao repositório
oficial `marcelinobjr/apex-gp-manager-2-0-skuogw348`. Componentes DS usam
exclusivamente ícones Lucide. Diretriz permanente em `DIRETRIZES-ASSETS.md`.

## 10. Riscos residuais

| Risco                                                                                      | Prob. | Impacto | Mitigação                                                                      |
| ------------------------------------------------------------------------------------------ | ----- | ------- | ------------------------------------------------------------------------------ |
| Suítes `test:*` sem execução na plataforma (validação de regressão externa)                | —     | Baixo   | Gate obrigatório em Node local/CI a partir do APEX-REDESIGN-01 (§7.2)          |
| Divergência `tokens.css` × `tokens.ts` (manutenção em dois lugares)                        | Média | Baixo   | Script de verificação previsto para a homologação da Etapa F de cada grupo     |
| Wrappers DS sem consumidores (código morto até o Grupo 01)                                 | Alta  | Baixo   | Adoção começa no APEX-REDESIGN-01; barrel centraliza; galeria demonstra o uso  |
| Acessibilidade/contraste das telas antigas (fora do DS)                                    | —     | Médio   | Migração grupo a grupo; auditoria A lista as pendências por tela               |
| Visual runtime da galeria não homologado por screenshot (plataforma não executa navegador) | —     | Baixo   | Verificação visual manual no preview (`/qa/design-system`, requer login admin) |

## 11. Rollback

Um commit por etapa/frente; revert seletivo:

```bash
git revert <commit-encerramento>  # docs A–F consolidados + guard (ver git log)
git revert 7699641                # Etapa C4 + barrel
git revert 5d5712d                # Etapa C3
git revert 2dedb80                # Etapa C2
git revert 3655e02                # Etapa B (tokens)
```

Nenhum componente `ds/` ou token `--ds-*` é consumido por telas do jogo, e o guard
apenas envolve a rota nova — portanto os reverts não afetam nenhuma página existente.

## 12. Prontidão para APEX-REDESIGN-01 (Grupo 01: Entrada e Carreiras)

Pronto. A fundação entrega: tokens `--ds-*` aditivos e sem conflito com o legado,
34 componentes apresentacionais via barrel, cores esportivas centralizadas,
inventário 1:1 dos componentes esportivos a reutilizar (`etapa-d-esportivos.md`),
galeria de demonstração protegida e procedimento de rollback por commit. O Grupo 01
(Entrada e Carreiras — login/cadastro, wizard de carreira, hub) deve começar pela
decisão `SessionStepper`: criar componente novo vs. adaptar o CSS
`.career-wizard-stepper` existente, seguido da migração visual 1:1 conforme as regras
da seção 12 de `etapa-d-esportivos.md`, com gate `test:*` em Node local/CI.
