# DIRETRIZ APEX-ASSET-CANON-01 — Fonte única e oficial de assets gráficos

> **Status:** PERMANENTE · **Registrada em:** 28/11/2026 (Etapa B do APEX-REDESIGN-00) · **Autoridade:** decisão do proprietário do projeto (MBJ)

## 1. Regra

O repositório oficial do projeto:

**https://github.com/marcelinobjr/apex-gp-manager-2-0-skuogw348**

é a **única fonte de assets gráficos** do APEX GP Manager 2.0 (logotipos, emblemas de equipes, carros, retratos de pilotos, circuitos, ícones e demais imagens).

## 2. É PROIBIDO

1. Usar imagens **geradas por IA** em qualquer tela, documentação ou material do jogo.
2. Extrair imagens de **apresentações (PowerPoints/pranchas)** para usar como asset.
3. Usar imagens de **fontes externas** (bancos de imagem, buscas na web, hotlinks) que não venham do repositório oficial acima.

## 3. Uso correto das pranchas

As apresentações (pranchas do redesign, ex.: APEX_17) são referência **exclusivamente de layout, composição e hierarquia visual**. NUNCA são fonte de imagens: todo asset visível nelas deve ser localizado no repositório oficial antes de entrar no código.

## 4. Abrangência e exceções

- Vale para todo código do app (`src/`), documentação (`docs/`) e materiais derivados.
- **Exceção única:** as imagens de placeholder do ambiente de desenvolvimento (serviço `img.usecurling.com` da plataforma Skip) podem ser usadas apenas em fixtures de QA/galeria, nunca como arte final do jogo.
- Assets que existem hoje no projeto (`public/`, `src/assets/`, sprite sheets) foram herdados do repositório oficial e permanecem válidos; novas imagens entram **somente** pelo repositório oficial.

## 5. Histórico de execução

- **Registrada** na documentação técnica na Etapa B do APEX-REDESIGN-00 (28/11/2026).
- **Nenhuma migração de assets foi realizada** nesta etapa (proibido pelo escopo): inventário, deduplicação e mecanismos de carregamento existentes (`src/lib/assets.ts`, `src/services/assetsResolver.ts`, sprite de emblemas) permanecem intocados — a execução operacional da diretriz ocorrerá em etapa própria, com autorização expressa.
