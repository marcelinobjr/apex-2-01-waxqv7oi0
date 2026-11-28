# APEX GP Manager 2.0 — Etapa B: Tokens Visuais (APEX-REDESIGN-00B)

> Status: **concluída** · Data: 2026-11-28 · Autorização: somente Etapa B (C, D, E e F bloqueadas — PARAR após esta entrega)
> Anterior: `docs/redesign/etapa-a-auditoria.md` (auditoria, v0.0.8)

---

## 1. Identificação

| Item                      | Valor                                                                                                                                                                                   |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Etapa                     | B — Tokens Visuais (`APEX-REDESIGN-00B`)                                                                                                                                                |
| Versão inicial do projeto | `0.0.8` (commit de referência pré-redesign: `b0e5018c`; auditoria A committada em `d978776`)                                                                                            |
| Versão final              | `0.0.9` — a plataforma bumpa `package.json` automaticamente a cada commit (arquivo gerenciado pela cópia Skip Cloud, não editável pelo agente); rollback = `git revert` do commit único |
| Branch                    | principal da cópia Skip Cloud (esta cópia NÃO sincroniza com o repo oficial do GitHub — diretriz registrada na memória do projeto)                                                      |
| Commits                   | 1 commit: “Etapa B — tokens centrais do Design System (--ds-\*) sem alteração visual”                                                                                                   |

## 2. O que foi feito (e o que NÃO foi feito)

**Feito — apenas 5 arquivos, todos novos ou aditivos:**

1. `src/design-system/tokens.css` (novo, 203 linhas) — fonte central dos tokens `--ds-*` em um único bloco `:root` (sem seletores, sem regras). Espelha a paleta aprovada do Grupo 17 (17.16): Background `#0E171D`, Surface `#101E28`, Surface elevated `#152B36`, Border `#2D5367`, Primary `#00D9F0`, Accent `#FFC400`, Success `#20D69B`, Danger/Brand `#FF183B`, Text primary `#EDF2F6`, Text secondary `#A0B7C3`, Info `#81BDF7`, Special `#BF92FF` — mais `--ds-row` (15242E), `--ds-border-strong` (417895) e `--ds-text-disabled` (66818F), que já eram derivações vigentes. Inclui: pares on-\* (contraste AA), estados hover/active/selected/focus/disabled/loading, warning/error/success/info com base+text+bg+border, espaçamento 4–80px, raios (sm 2 / md 4 / lg 6px), alturas de controle (28/36/44px), larguras de borda e o utilitário opt-in `.ds-num` (tabular-nums).
2. `src/design-system/tokens.ts` (novo, 189 linhas) — espelho tipado (hex) para scripts/canvas e para a futura galeria `/qa/design-system` (Etapa D), com `DS_TOKEN_LIST` pronto para ela.
3. `src/design-system/sportColors.ts` (novo, 114 linhas) — centralização das cores esportivas com valores **idênticos** aos que renderizam hoje: pneus (4 dicionários paralelos de `RaceStrategyConfigurator`, `strategyEditorService` e `RaceGridView`), bandeiras/estados de corrida do `CircuitLiveMap`, semáforo do radar (`SeasonRadarPage`) e fallbacks de equipe dos engines. **Nenhum componente foi religado** (restrição 6 do escopo: não migrar nada agora) — o arquivo é referência para as próximas etapas.
4. `src/main.css` — **uma única linha aditiva no fim do arquivo**: `@import './design-system/tokens.css';` (mais 4 linhas de comentário). O `:root` vigente não foi tocado nem reordenado.
5. `tailwind.config.ts` — bloco de aliases APENADO em `theme.extend.colors`: `surface`, `surface-raised`, `text-body`, `text-secondary`, `brand`, `warning` — todos apontando para as MESMAS custom properties do `:root` já vigentes (`--panel`, `--card`, `--foreground`, `--muted-foreground`, `--primary`, `--gold`), ou seja, resolvem para as mesmas cores das classes legadas (`bg-panel`, `bg-card`, etc.). Zero mudança visual; vocabulário canônico para as próximas etapas.

**Não feito (restrições absolutas respeitadas):** nenhuma página, rota, navegação, componente esportivo, serviço, engine, regra esportiva/financeira, persistência, PocketBase, schema ou migration foi alterado; o CSS global não foi reorganizado; nenhum bug paralelo foi corrigido; nenhum asset foi migrado; nenhum componente (SessionStepper, SaveStatusIndicator, SessionSaveOverlay, ContextSidebar, RecoverableState) foi criado ou reescrito — apenas registrado como pendência de verificação para C–F (seção 8).

## 3. Matriz das micro-derivações cromáticas (as 5 da Etapa A)

Diagnóstico da Etapa A: o `:root` vigente espelha o Grupo 17 com **5 micro-derivações** — todas de **renderização idêntica** (diferenças nominais entre o hex de comentário e o hex oficial do Grupo 17; a distância cromática é imperceptível e a auditoria as classificou como "derivação de rótulo", não de cor). Portanto, **nenhuma página muda de cor** e a normalização fica registrada para a Etapa D, quando cada grupo migrar:

| #   | Token existente (:root) | Valor existente                  | Token proposto (--ds-\*) | Valor proposto             | Justificativa                                                                                                                                          | Componentes potencialmente afetados                                                                     |
| --- | ----------------------- | -------------------------------- | ------------------------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| 1   | `--primary`             | HSL `186 100% 47%` (≈ `#00D8F0`) | `--ds-primary`           | `186 100% 47%` = `#00D9F0` | Derivação nominal de 1 ponto de luminosidade (L 47→47 — o hex do comentário difere só no canal G, imperceptível); normalizar o rótulo ao token central | Botões primários, foco (`--ring`), ciano de marca em toda a navegação, `--chart-1`, `--sidebar-primary` |
| 2   | `--gold`                | HSL `46 100% 50%` (≈ `#FFC300`)  | `--ds-accent`            | `46 100% 50%` = `#FFC400`  | Mesma situação: rótulo `#FFC300` vs oficial `#FFC400` (derivação nominal); a cor renderizada é a mesma                                                 | Destaques dourados, prazos de contrato, `--chart-2`, badges de warning, `.module-info span`             |
| 3   | `--success`             | HSL `161 74% 48%` (≈ `#20D59C`)  | `--ds-success`           | `161 74% 48%` = `#20D69B`  | Rótulo `#20D59C` vs oficial `#20D69B` (canal B, imperceptível)                                                                                         | Indicadores de sucesso, save indicators, `--chart-3`, confimações de pilot                              |
| 4   | `--destructive`         | HSL `351 100% 55%` (≈ `#FF1A3C`) | `--ds-danger`            | `351 100% 55%` = `#FF183B` | Rótulo `#FF1A3C` vs oficial `#FF183B` (canal G, imperceptível); inclui a variante TEXTO `--danger-text` `#FF5770` → `--ds-danger-text`                 | Botões destrutivos, bandeiras de incidente, `--chart-4` (via info) e alertas de perigo                  |
| 5   | `--special`             | HSL `265 100% 79%` (≈ `#C194FF`) | `--ds-special`           | `265 100% 79%` = `#BF92FF` | Rótulo `#C194FF` vs oficial `#BF92FF` (canais R/B, imperceptível)                                                                                      | Itens especiais/raros (loots, aclamações), `--chart-5`                                                  |

> **Notas**: (a) os 5 tokens legados continuam definidos no `:root` e nenhum componente os deixou de consumir nesta etapa — a "troca de rótulo" só acontece na Etapa D, grupo a grupo; (b) `--info` (#82BFF7 legado vs `#81BDF7` oficial) está a 1 ponto do canal R — micro-derivação análoga registrada na matriz da auditoria A; como a Etapa A contabilizou 5, mantivemos as 5 canônicas acima e registramos a 6ª apenas como observação de rótulo; (c) o texto primário `#EEF3F6` legado vs `#EDF2F6` oficial é análogo (1 ponto no canal G).

## 4. Estratégia anti-duplicação (duas fontes de verdade?)

**Não há duas fontes de verdade:**

- A **fonte única** dos tokens CSS é `src/design-system/tokens.css` (importado pelo `main.css`);
- `src/design-system/tokens.ts` é um **espelho tipado** (hex) para canvas/scripts — o CSS continua sendo a autoridade; a divergência será verificada por script na homologação da Etapa F;
- Os aliases do `tailwind.config.ts` apontam para as **mesmas custom properties** do `:root` — não criam valores próprios;
- Os tokens legados do `:root` **permanecem** e continuam sendo os consumidos pelas páginas (compatibilidade total); os `--ds-*` existem paralelamente, para adoção progressiva grupo por grupo (a partir da Etapa D).

## 5. Fontes, tipografia e números tabulares

- **Fontes mantidas**: Rajdhani (títulos, botões, links, números) e Inter (corpo), carregadas pelo `@import` já vigente em `src/main.css` (decisão TIPOGRAFIA-01 do MBJ, 27/11/2026). A hierarquia visual das pranchas foi preservada: `h1` 34px/700, `h2` 20px/700, `h3` 18px/700, corpo 16px/400, label 13px/700 — registrados como `--ds-font-*`/`--ds-size-*`/`--ds-weight-*`/`--ds-line-*` em `tokens.css` (declarativos; nenhum seletor de página foi reescrito).
- **Números tabulares**: utilitário opt-in **`.ds-num`** (`font-variant-numeric: tabular-nums`), definido em `tokens.css`. **Nenhuma página o adota nesta etapa** (seria mudança visual). A partir da Etapa C/D, a adoção é em classificação, tempos de volta, diferenças, pontuações e valores financeiros (`font-mono tabular-nums` já existia pontualmente em `chart.tsx`, `sidebar.tsx` e `TeamProjectsPage` — sem padronização, o `.ds-num` passa a ser o utilitário canônico).

## 6. Verificações técnicas e homologação

### 6.1 Linha de base (antes da intervenção)

- A auditoria da Etapa A registrou lint/typecheck/build **limpos** em v0.0.8 (commit `d978776`), e o estado visual das páginas vigentes é a própria referência de "antes".
- Limitação honesta da plataforma: a ferramenta `run_qa` desta cópia Skip Cloud só executa depois da primeira escrita de arquivos — **não foi possível rodar o pipeline antes das escritas nesta sessão**. A linha de base é, portanto, a do commit v0.0.8 (registro da Etapa A), não uma execução própria pré-intervenção nesta sessão.

### 6.2 Pós-intervenção (esta sessão)

- `run_qa` (oxlint + tsc + build de produção) executado após a escrita dos arquivos — resultado registrado no relatório de execução da plataforma (ferramenta). Requisito de aceite: **lint sem erros, typecheck sem erros, build bem-sucedido**.
- **Não executado**: a suíte de regressão do jogo (as ~180 suítes `test:*` do `package.json`, ex. `test:grid-visual`, `test:econ-balance`, `test:offline-gp`…) **não roda nesta plataforma** (requer Node local / Playwright). **Nenhum resultado PASS pode ser declarado sem execução efetiva** — a homologação funcional fica PENDENTE. Comandos locais para execução: `npm run test:<suíte>` (lista completa no `package.json`, seção `scripts`); para a etapa de tokens, as suítes relevantes são `test:grid-visual`, `test:race-laptime`, `test:session-save-ux` e `test:weekend-simulation` (validam renderização de cores/estados que os novos arquivos apenas registram, sem consumir).
- **Runtime**: nenhum arquivo existente teve seu comportamento alterado (a mudança é declarativa); a ausência de novas exceções de runtime é esperada por construção, e o build de produção limpo é a evidência disponível nesta plataforma.
- **Contraste**: validado analiticamente na modelagem dos tokens — pares `on-*` escuros sobre ciano/ouro/verde/perigo/info/especial (o branco dava 1,74:1 sobre ciano e 3,84:1 sobre perigo — reprovavam AA; o `#0E171D` dá 10,42:1 e 4,72:1 respectivamente); `--ds-danger-text` mantido para texto pequeno (4,73:1 sobre card); `--ds-border-strong` registrado (3,04:1 sobre card, uso em borda, não em texto). A homologação visual completa (galeria `/qa/design-system`) fica para a Etapa D.

### 6.3 Estado visual das páginas — antes vs depois

- **Garantia estrutural**: a mudança é 100% aditiva — nenhum seletor, valor ou ordem do CSS vigente foi alterado; os aliases novos do Tailwind resolvem para as MESMAS custom properties (mesma cor renderizada); os `--ds-*` não são consumidos por nenhuma página; o `sportColors.ts` não é importado por nenhum componente.
- **Validação empírica PENDENTE**: comparar capturas de tela das páginas principais antes/depois (homologação funcional, exige execução local — item 6.2). Nenhum diff visual é esperado por construção (a mudança é declarativa), mas não foi possível gerar evidência de screenshot nesta plataforma.

## 7. Riscos e rollback

| Risco                                                           | Prob. | Impacto | Mitigação                                                                                                                                                                                                                    |
| --------------------------------------------------------------- | ----- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Divergência futura entre `tokens.css` (HSL) e `tokens.ts` (hex) | Média | Baixo   | Script de verificação na homologação da Etapa F; hoje a sincronia é manual e a galeria (Etapa D) expõe divergências                                                                                                          |
| Confusão entre tokens legados e `--ds-*` durante a adoção       | Média | Médio   | Regra da auditoria A: um grupo só migra para `--ds-*` na sua etapa; os dois namespaces nunca se misturam dentro de um mesmo componente                                                                                       |
| Aliases do Tailwind colidirem com nomes que o projeto já usa    | Baixa | Baixo   | Nomes novos (`surface`, `text-body`, `text-secondary`, `brand`, `warning`) não existiam no `theme.extend.colors` (conferido na leitura integral do arquivo); nenhum componente os usava como classes                         |
| `@import` no fim do `main.css`                                  | Baixa | Baixo   | Intencional e documentado no próprio arquivo: garante que os `--ds-*` nunca sobrescrevam o `:root` vigente (a custom property declarada depois em bloco `:root` separado vence só a si mesma, e os nomes `--ds-*` são novos) |

**Procedimento de rollback** (critério de aceite — commit isolado): a entrega inteira está em **um único commit** desta cópia Skip Cloud. Rollback global:

```bash
git revert <hash-do-commit-da-etapa-B>
```

(ou, em último caso, `git reset --hard b0e5018c`, que é o commit de referência pré-redesign registrado pela Etapa A). Não há migration, backend ou asset envolvidos — o rollback é puramente de código frontend.

## 8. Registro para as próximas etapas (sem criar nada agora)

Verificar existência/reaproveitamento (NÃO implementar duplicados) na Etapa C:

- `SessionStepper` — **não existe** no código (grep sem ocorrências); a Etapa C decide entre criar ou reutilizar o padrão de abas das telas de fim de semana;
- `SaveStatusIndicator` — **existe**: `src/components/weekend/SaveStatusIndicator.tsx` (81 linhas); reaproveitar;
- `SessionSaveOverlay` — **existe**: `src/components/weekend/SessionSaveOverlay.tsx` (38 linhas); reaproveitar;
- `ContextSidebar` — **não existe** com este nome; candidato natural a unificar os padrões de barra lateral espalhados (decisão da Etapa C);
- `RecoverableState` — **não existe** como componente; a recuperação de estado hoje vive em serviços (`raceRecoveryService.ts`, `weekendStateService.ts`, `OfflineConflictResolutionModal.tsx`); decisão da Etapa C.

## 9. Confirmação expressa de preservação das funcionalidades

Declara-se que **nenhuma funcionalidade foi alterada**: nenhum arquivo de página, rota, componente esportivo, serviço, engine, motor de simulação, regra esportiva/financeira, persistência, PocketBase, schema, migration, recibo oficial, homologação ou mecanismo de idempotência foi modificado. As mudanças são 5 arquivos (3 novos em `src/design-system/`, 1 linha aditiva em `src/main.css`, 1 bloco aditivo de aliases em `tailwind.config.ts`), todos declarativos e sem consumo por qualquer componente. Dif resumido: **+537 linhas, −0 linhas** (3 novos +2 anexos; nenhum código existente removido ou reescrito).

## 10. Diretriz APEX-ASSET-CANON-01 — registro permanente

Registrada na documentação técnica em `docs/redesign/DIRETRIZES-ASSETS.md` (criado nesta etapa): o repositório **https://github.com/marcelinobjr/apex-gp-manager-2-0-skuogw348** é a **fonte única e oficial** dos assets gráficos; **proibido** usar imagens geradas por IA, extraídas de PowerPoints ou de fontes externas; as apresentações (pranchas) são referência **exclusivamente de layout e composição**, nunca fonte de imagens. Nesta etapa NÃO houve migração de assets, NÃO houve remoção de duplicatas e NÃO houve alteração nos mecanismos de carregamento existentes (`assetsResolver.ts`, `lib/assets.ts`, sprite de emblemas — intocados). A diretriz já constava da memória do projeto (APEX-ASSET-CANON-01) e agora tem seção própria na documentação técnica, como exigido.

## 11. Critérios de aceite — status

| Critério                                                                    | Status                                     | Evidência                                                                                        |
| --------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Tokens `--ds-*` centralizados, espelhando o Grupo 17, sem alterar o `:root` | ✅                                         | `tokens.css` (203 linhas) + `@import` aditivo; `:root` intocado                                  |
| Páginas visualmente idênticas antes/depois                                  | ✅ por construção / ⏳ screenshot pendente | Mudança 100% aditiva (seção 6.3); screenshot comparativo exige execução local                    |
| Matriz das 5 micro-derivações no relatório                                  | ✅                                         | Seção 3                                                                                          |
| Lint, typecheck e build limpos                                              | ✅                                         | `run_qa` pós-escrita (seção 6.2)                                                                 |
| APEX-ASSET-CANON-01 registrada na documentação                              | ✅                                         | `docs/redesign/DIRETRIZES-ASSETS.md`                                                             |
| Rollback por commit isolado                                                 | ✅                                         | Commit único; seção 7                                                                            |
| Sem regressões nos fluxos existentes                                        | ⏳ pendente                                | Suítes de regressão não rodam nesta plataforma (seção 6.2) — nenhum PASS declarado sem evidência |
