# APEX PILOTOS — PROGRESSO DO REDESIGN 03.01

## Última rodada (v0.0.137, commit 762fd52)

- Escopo: APENAS cabeçalho + barra lateral da prancha "Proposta visual 03.01" em /equipe/pilotos.
- Arquivos alterados:
  - src/pages/TeamDriversPage.tsx — cabeçalho e sidebar dentro de `<div className="apx2pc-page">` + `<div className="apx2pc-shell">` (grid retangular, sem :has nem áreas em L).
  - src/main.tsx — import de `./design-system/team-drivers.css` (APÓS team-hub.css), antes ausente.
  - src/design-system/team-drivers.css — SEM mudança nesta rodada; todas as regras .apx2pc-\* já existiam desde v0.0.136.

## Localização dos blocos (TeamDriversPage.tsx)

- Cabeçalho: bloco `<header className="apx2pc-header">` a partir de ~linha 926 (breadcrumb .apx2pc-breadcrumb com Link para /equipe, título .apx2pc-title "PILOTOS E CONTRATOS", subtítulo .apx2pc-subtitle).
- Sidebar: bloco `<aside className="apx2pc-sidebar">` a partir de ~linha 869 (.apx2pc-sidebar-card, .apx2pc-teamline com emblema e nome, .apx2pc-side-rows com folha/vínculos/temporada, botão .apx2pc-btn-ghost "Voltar à Central" → Link /equipe).
- Corpo inteiro da página (moral, abas, cartões, contratos, modais, dialogs) está dentro de `<div className="apx2pc-content space-y-6">` (~linha 943 a ~2492) — PRESERVADO sem refatoração; apenas indentação local no fechamento.

## Dados usados (já disponíveis, nenhum fetch novo)

- Equipe ativa: `teams.find((t) => t.id === career.managed_team_id)` (fonte: @/data/game).
- Emblema: `assetsResolver.teamEmblem(career.managed_team_id)` (fonte: @/services/assetsResolver) + fallback .apx2pc-emblem-fallback quando null.
- Temporada: `career.current_year || 2026`.
- Folha/vínculos: derivados de `managedTeamContracts` (contratos ACTIVE) — `cargaSemana` ~linha 862.

## Classes apx2pc-\* usadas nesta rodada

- .apx2pc-page, .apx2pc-shell, .apx2pc-sidebar, .apx2pc-sidebar-card, .apx2pc-teamline, .apx2pc-emblem, .apx2pc-emblem-fallback, .apx2pc-team-name, .apx2pc-team-season, .apx2pc-side-rows, .apx2pc-side-row, .apx2pc-payroll, .apx2pc-side-note, .apx2pc-header, .apx2pc-head-row, .apx2pc-title-block, .apx2pc-breadcrumb, .apx2pc-bc-current, .apx2pc-title, .apx2pc-subtitle, .apx2pc-content, .apx2pc-btn-ghost.

## Responsivo (já definido no CSS)

- max-width 1024px: shell vira coluna única com ordem header → sidebar → content (sidebar reorganiza acima do conteúdo).
- max-width 640px: .apx2pc-head-row empilha; botões de ação esticam.
- max-width 1180px: cards-grid vai para 2 colunas (ainda não usado nesta tela).

## Verificações feitas

- run_qa verde (setup, lint, typecheck, build) — nenhum erro novo.
- Visual no preview NÃO executável nesta plataforma — validar 1440×900, ~1081px e 390px manualmente.

## Pendências (próximas rodadas do 03.01)

- Adaptar os DOIS CARTÕES DOS TITULARES (d1/d2) à imagem da prancha (usa .apx2pc-card, .apx2pc-cards-grid, .apx2pc-portrait, .apx2pc-badge-titular, .apx2pc-driver-row, .apx2pc-driver-number já definidos no CSS).
- Depois: cartão da reserva (.apx2pc-card--reserva, .apx2pc-badge-reserva).
- Depois: abas (.apx2pc-tabsbar), matriz contratual (.apx2pc-contract-\*), payroll no sidebar já ok.
- Header não tem ação no lado direito ainda (.apx2pc-head-actions reservado).
