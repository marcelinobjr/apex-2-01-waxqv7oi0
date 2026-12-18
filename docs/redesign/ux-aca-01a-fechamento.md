# UX-ACA-01A — Fechamento da validação da entrega (v0.0.645, commit aff8433)

Data: 18/12/2026 · Base efetiva: `main` @ aff8433 (v0.0.645) · Arquivo auditado: `src/pages/DriverAcademyPage.tsx`

## 1. Contexto

A rodada anterior (v0.0.645) gravou `DriverAcademyPage.tsx`, mas o QA executou antes da
gravação e saiu truncado (apenas `RdFabricationTab.tsx(110,13) TS2394 'data_warning'`,
provável baseline 110/113). Esta rodada fecha a verificação com saída não truncada,
discriminada por arquivo.

Diferença 2687751 (v0.0.643) → aff8433 (v0.0.645): conforme o registro da plataforma,
o único arquivo gravado foi `DriverAcademyPage.tsx`. A leitura integral do arquivo
confirma que o conteúdo dele é exatamente o estado pós-01A descrito no checkpoint
(detalhado na seção 3). Não há outros arquivos alterados entre 643 e 645.

## 2. Ordem de execução cumprida

1. Leitura integral do estado atual de `DriverAcademyPage.tsx` (~3.430 linhas) e
   conferência item a item contra o checkpoint 01A (seção 3).
2. Nada faltando de tamanho corrigível por patch pequeno — nenhum botão V0 remanescente
   no cabeçalho global; nenhum patch aplicado nesta rodada.
3. Nada do 01B implementado (cards novos, 70/30, painel do selecionado, menu
   "Gerenciar vínculo", rótulos de licenciamento) — preservados os que já funcionam.
4. QA completo executado após a última escrita (esta gravação de relatório é a última
   escrita; o log completo de build/TS está discriminado no relato final da rodada).
5. Navegador indisponível nesta execução: validação visual e de navegação declarada
   PENDENTE (sem simular GP; sem criar dados na carreira real).

## 3. Checklist 01A — estado encontrado no código (v0.0.645)

### (a) Turma inicial exclusiva do Radar — CONCLUÍDO

- Bloco "Turma Inicial de Jovens Pilotos" está DENTRO de `<TabsContent value="radar">`
  (linhas ~688–724): botão "Gerar turma inicial — 6 pilotos" quando `!isV0Completed`
  (abre `confirmV0ModalOpen`, desabilitado durante `generatingV0`), e botão "Turma
  inicial já incorporada ({v0Drivers.length})" quando concluída (abre
  `showV0AlreadyCompletedDialog` — consulta da turma).
- Cabeçalho global (linhas ~442–460): apenas badge "Nível X/5 da Instalação" e atalho
  "Melhorar Instalação" → `/equipe/instalacoes`. NENHUM botão de Turma Inicial
  remanescente no cabeçalho.
- Estados/handlers preservados no nível da página: `confirmV0ModalOpen`,
  `generatingV0`, `showV0SuccessDialog`, `showV0AlreadyCompletedDialog`,
  `handleExecuteV0Generation` (linhas ~193–196 e ~383–403) com geração única por
  carreira via `initialRookieBatchService.executeAndPersistV0Batch` e `alreadyCompleted`
  tratado com toast informativo.
- Diálogos V0 (confirmação exata, sucesso, já incorporada) montados no nível da página
  (linhas ~2580+), FORA dos TabsContent — não duplicados.
- Acesso não depende de jovens contratados: o bloco é renderizado incondicionalmente
  na aba radar; trocar de aba / abrir a página não gera pilotos (geração só no clique
  confirmado).

### (b) Estrutura de abas e rotas — CONCLUÍDO

- Cinco abas (linhas ~466–486): `minha-academia` (padrão, linha 104),
  `radar`, `treinamentos`, `categorias-base`, `licenciamento`.
- Rotas `/equipe/academia` e `/academia` declaradas em `App.tsx` (linhas ~423–437),
  ambas renderizando `DriverAcademyPage`, protegidas.
- Título "Academia da Equipe" + retorno `/equipe` + equipe real
  (`overview.teamName`) no cabeçalho (linhas ~407–461). Temporada real (`currentYear`)
  exibida nos conteúdos (ex.: aba categorias-base, linha ~1104).

### (c) Indicadores compartilhados — CONCLUÍDO

- `overview.occupiedSlots / totalCapacity / availableSlots`: título "Talentos
  Vinculados (n/total)" + badge "vagas restantes" em Minha Academia (linhas
  ~1418–1439) e card "Capacidade de Vínculos" (linhas ~520–546).
- `getActiveTrainingSlotsOccupied` + `capabilities.trainingSlots` (badge "Treinos
  ativos", linha ~1444; TPC consome 2 vagas — `program.slotsConsumed` no catálogo,
  linha ~2394).
- Estrutura: nível real `capabilities.level`/5 (badge do cabeçalho, linha ~447; card
  Estrutura Física, linhas ~496–517).
- `calculateTeamAcademyAnnualSpend` como compromisso anual, separado de caixa
  (bloco "Custo anual da Academy", linhas ~1409–1430).

### (d) Painel expansível Estrutura e benefícios — CONCLUÍDO

- Botão "Estrutura e benefícios" (linha ~1453) alterna `showStructurePanel`; painel
  renderizado dentro de `minha-academia` (linhas ~492–683) com nível, scouting,
  eficiência, modificador de custos, benefícios ativos, regra de proteção de
  potencial/atributos e card "Modernização da Sede" com manutenção anual e acesso a
  `/equipe/instalacoes` (linha ~677). `/estruturas` permanece rota viva no `App.tsx`.
- Retirada da antiga Visão Geral não deixou conteúdo sem acesso.

### (e) Modais renderizados e alcançáveis — CONCLUÍDO

- Perfil: `DriverProfileDialog` (linha ~2549) ← `setProfileDriverId` no Radar e em
  Minha Academia.
- Contratação: `AcademyContractModal` (linha ~2564) ← "Contratar para Academia"
  (linha ~958), apenas quando elegível (`checkAcademyEligibility`).
- Renovação / Liberação / Promoção Reserva / Promoção Titular: quatro botões por card
  em Minha Academia (linhas ~1657–1728) com bloqueios e motivos explícitos; modais
  correspondentes no nível da página.
- Histórico: "Linha Temporal & Histórico →" (linha ~1740) ← `timelineTargetDriver`.
- Turma inicial: diálogos V0 (seção a).
- Treino: sessões ativas com "Ver Relatório →" e catálogo dos 5 programas na aba
  treinamentos (linhas ~2350–2460).
- TPC: `TpcSessionModal` (linha ~2533) ← card TPC ("Configurar Teste Privado TPC →",
  linha ~2417) e sessões TPC (linha ~2358), com `onNavigateToLicensing`.

## 4. QA

Resultado discriminado por arquivo registrado no relato final da rodada (executado
após a última escrita). `RdFabricationTab.tsx(110,13) TS2394 'data_warning'`: origem
PRÉ-EXISTENTE documentada como baseline 110/113 em rodadas anteriores; comparada com
a base — presente na 0.0.643 e não causada pela UX-ACA-01 (o arquivo não foi tocado
por esta missão).

## 5. Pendências

- Validação visual e de navegação (duas rotas, cinco abas, expansão, diálogos,
  1440×900 e 390×844): PENDENTE — navegador indisponível nesta execução; prancha
  visual não recebida nesta rodada.
- 01B (cards novos, divisão 70/30, painel do selecionado, menu "Gerenciar vínculo",
  rótulos de licenciamento): PERMANECE NECESSÁRIO para concluir a UX-ACA-01.
