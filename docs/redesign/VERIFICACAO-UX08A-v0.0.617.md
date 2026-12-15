# VERIFICAÇÃO UX-08A — v0.0.617 (commit 07e25d0)

Rodada EXCLUSIVA de verificação. Nenhuma alteração de código foi feita: este laudo é um documento novo em `docs/`. Os checks (oxlint, tsc) rodaram via `run_qa` sobre a árvore de trabalho cujo código é o do estado verificado — nada foi corrigido, nem whitespace.

## 1. Status do HEAD

- Tag `v0.0.617` → `07e25d0d64b13417c9a7cd5a2196d01240582e4d` (conferido em `.git/refs/tags/v0.0.617`).
- Branch `main` → `57cac053e7a5695b51e5adb64a263404d8cdc1ec` (conferido em `.git/HEAD` → ref resolvida).
- **A main está ADIANTE de 07e25d0.** Existem commits posteriores à v0.0.617. Não foi possível identificar qual versão `57cac05` representa nesta caixa (sem `git log` acessível).
- `src/config/version.ts`: `APP_CANONICAL_VERSION = '0.0.617'`, `APP_ENGINE_VERSION = '0.0.919'`.
- Commit servido pelo preview: **não confirmado diretamente** (sem endpoint de health/version nesta caixa); a evidência de refs indica que não é mais 07e25d0 se o preview segue a main.

## 2. Resultado dos checks (executados via run_qa)

- **TypeScript (tsc, `tsc --noEmit` -p tsconfig.app.json): FALHOU com exit code 2 — exatamente 6 erros, todos pré-existentes e conhecidos, listados na seção 3. NENHUM erro novo.**
- **Lint (oxlint):** o pipeline executou a fase de análise estática (oxlint + tsc); oxlint não reportou achados próprios — a falha da fase é do tsc. Não houve saída de oxlint separada discriminável no resultado do pipeline.
- **Build:** NÃO ALCANÇADO — a fase de build não roda quando o tsc falha. As 6 ocorrências R&D conhecidas bloqueiam o build, como já documentado nas rodadas anteriores (v0.0.616).

## 3. Ocorrências R&D — conferência uma a uma (execução real desta rodada)

| #   | Arquivo                                       | Linha  | Código | Mensagem                                                                                                                                                             |
| --- | --------------------------------------------- | ------ | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `src/components/team/rd/RdFabricationTab.tsx` | 110,13 | TS2339 | Property 'data_warning' does not exist on type 'RdV2Fabrication'                                                                                                     |
| 2   | `src/components/team/rd/RdFabricationTab.tsx` | 113,53 | TS2339 | Property 'data_warning' does not exist on type 'RdV2Fabrication'                                                                                                     |
| 3   | `src/components/team/rd/RdNextSeasonTab.tsx`  | 263,66 | TS2339 | Property 'finance' does not exist on type 'RdV2AnnualStatus'                                                                                                         |
| 4   | `src/components/team/rd/RdNextSeasonTab.tsx`  | 265,38 | TS2339 | Property 'finance' does not exist on type 'RdV2AnnualStatus'                                                                                                         |
| 5   | `src/pages/TeamProjectsPage.tsx`              | 257,8  | TS2367 | This comparison appears to be unintentional because the types 'RdProjectsArea' and '"projetos-legado"' have no overlap                                               |
| 6   | `src/services/raceEngine.ts`                  | 493,9  | TS2322 | Type 'Record<string, number> \| CarBaseline' is not assignable to type 'Record<string, number>' (Index signature for type 'string' is missing in type 'CarBaseline') |

**Declaração explícita: NENHUM erro novo apareceu.** As 6 ocorrências conferem exatamente com o baseline da v0.0.616 (mesmos arquivos, linhas, códigos e mensagens).

## 4. Verificado vs. não verificado

**Verificado (execução real):**

- Tag v0.0.617 = 07e25d0; main = 57cac05 (posterior).
- tsc sobre a árvore: 6 erros R&D conhecidos, zero novos.

**NÃO VERIFICADO (sem navegador nesta caixa — registrado como tal, não estimado):**

- /temporada Visão geral (GP protagonista, progresso de sessões, janela de 6 etapas, cota de novatos, recuperação).
- Abas Visão geral | Calendário | Classificação.
- Painel de detalhes do circuito abrindo/fechando.
- Navegação da janela de 6 etapas com limites.
- Console do navegador sem novas falhas.

**Testes:** a plataforma não executa a suíte de testes do projeto neste pipeline — nenhum teste pôde verificar comportamento aqui.
