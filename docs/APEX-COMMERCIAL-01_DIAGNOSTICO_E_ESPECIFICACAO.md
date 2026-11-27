# APEX GP MANAGER 2.0 — APEX-COMMERCIAL-01

## Diagnóstico e Especificação Técnica: Planos, Usuários e Direitos de Acesso

**Data do Levantamento:** 2025  
**Ambiente:** Skip Cloud (PocketBase) + React/Vite/TypeScript  
**Versão Base da Aplicação:** `src/config/version.ts` -> `0.0.304` (Commit `7c66b52` - CATEGORIAS-BASE-01)  
**Modo desta Rodada:** Diagnóstico e Especificação Apenas (Zero commits de código produtivo ou migrações precipitadas).

---

## SUMÁRIO EXECUTIVO

O presente relatório atende à diretriz **APEX-COMMERCIAL-01**, que prepara o APEX GP Manager 2.0 para monetização comercial sob modelo **Freemium Sem Pay-to-Win**, assegurando paridade competitiva no motor esportivo, controle rigoroso de cota de carreiras, segregação absoluta entre funções administrativas (`OWNER`) e planos comerciais (`PREMIUM`), e arquitetura de _entitlements_ com autoridade estrita server-side no PocketBase.

A investigação profunda nas migrações (`0001` a `0038`), esquemas do PocketBase, hooks de backend (`pb_hooks`), serviços de domínio e componentes de interface evidenciou que a aplicação já possui um núcleo robusto de autenticação por e-mail/senha, controle de sessões e concorrência por recibos idempotentes (`career_receipts`), mas **opera atualmente sem qualquer infraestrutura de planos, assinaturas, auditoria administrativa de billing ou validação server-side de cotas de carreira**.

Abaixo detalha-se o estado real encontrado, matrizes de permissão e planos, modelo de dados proposto (pronto para a migração `0039`), contratos server-side de segurança, desenho de expansão do ADM, métricas e o plano de implantação sequencial recomendado.

---

## SEÇÃO A — DIAGNÓSTICO ATUAL DETALHADO (EVIDÊNCIAS DE CÓDIGO)

### 1. Autenticação, Perfis e Controle de Sessão

- **Provedor de Auth:** Local por e-mail/senha via PocketBase padrão (`_pb_users_auth_`).
  - _Evidência:_ Consulta ao endpoint de configuração revelou `get_auth_config: "No auth configuration is available"`. Não há OAuth ativo no momento.
- **Coleção `users`:**
  - Campos existentes: `name` (text), `avatar` (file), `role` (select: `admin` | `user`), `last_login_at` (date), `is_disabled` (bool), `created`, `updated`.
  - Índices únicos: `tokenKey` e `email`.
  - _Ponto Crítico Identificado:_ O campo `users.role` possui enum rígido `['admin', 'user']` (definido na migração `0031_users_role_access_log.js`). Não existem ainda os papéis `OWNER`, `PLAYER` ou `SUPPORT`.
- **Uso de `is_disabled`:**
  - No frontend, `src/services/userService.ts` (linhas 13-28) verifica `record.is_disabled` após login; se verdadeiro, limpa o `authStore` e rejeita a autenticação com erro `CONTA_DESATIVADA`.
  - _Vulnerabilidade Server-Side:_ As regras de API nas coleções do PocketBase (ex.: `careers`, `academy_contracts`) utilizam `@request.auth.id != ""`, **sem** checar `@request.auth.is_disabled != true`. Um usuário suspenso que já possua JWT válido continua conseguindo ler e escrever no backend até a expiração do token, a menos que uma hook rejeite explicitamente ou o token seja invalidado (`tokenKey`).
- **Coleção `access_log`:**
  - Estrutura: `user` (relation -> `users`), `event` (select: `LOGIN`, `LOGOUT`, `SIGNUP`), `ip` (text), `user_agent` (text), `created` (autodate).
  - Execução real: Em `src/contexts/AuthContext.tsx` e `src/services/userService.ts` (linhas 60-84, 120-136, 175-190), os métodos `login()`, `register()` e `logout()` chamam `recordAccessLog(userId, 'LOGIN' | 'SIGNUP' | 'LOGOUT')`. Testes e consultas ao banco confirmaram registros reais gravados.

### 2. Carreiras e Limites de Cota

- **Coleção `careers`:**
  - Campos existentes: `user_id` (relation -> `users`), `name`, `initial_year`, `current_year`, `universe_type`, `manager_archetype_id`, `managed_team_id`, `managed_team_power_factor`, `master_seed`, `rules_frozen` (json), `teams_config_frozen` (json), `calendar_frozen` (json), `engine_wear_multiplier`, `aero_wear_multiplier`, `rookie_max_age`, `rookie_fp_fine_usd`.
- **Cota de Carreiras Existente:**
  - O arquivo `src/config/careerLimits.ts` define:
    ```typescript
    export const CAREER_LIMITS = {
      MAX_ACTIVE_CAREERS: 3,
      MAX_TOTAL_CAREERS: 10,
    } as const
    ```
  - `CareersPage.tsx` (linhas 85-98) e `CreateCareerPage.tsx` (linhas 84-105) usam `hasReachedCareerLimit(careers.length)` para desabilitar o botão "Nova Carreira" e redirecionar em caso de limite atingido.
  - _Vulnerabilidade Server-Side:_ `src/services/career.ts` (método `createCareer`, linhas 480-550) cria registros diretamente em `pb.collection('careers').create(...)`. A migração `0032_career_collections_rls.js` possui como `createRule: '@request.auth.id != ""'`. **Não há qualquer hook ou validação de limite no PocketBase.** Um usuário Free pode fazer um POST direto via API e criar dezenas de carreiras contornando o frontend.

### 3. Personalização e "Universo"

- **Estado de `universe_type`:**
  - Em `src/pages/CreateCareerPage.tsx` (linhas 120-180), o formulário permite escolher:
    - `standard` (Temporada Oficial 2024 / Canônica)
    - `custom` (Personalizado)
  - No entanto, a tela de criação apenas expõe campos de nome da carreira, ano inicial, escolha da equipe gerenciada e arquétipo do chefe de equipe.
  - **Editor de equipes/pilotos:** Inexistente. Não há tela nem serviço para renomear equipes, renomear pilotos canônicos na carreira, trocar pinturas ou customizar atributos iniciais.
  - **Ajuste de força (`managed_team_power_factor`):** O campo existe na tabela `careers`, mas na UI não há controle deslizante ou seletor exposto para o usuário.
  - **Calendário Inicial:** O calendário canônico de 24 etapas é congelado em `calendar_frozen` a partir de `official_calendars`, sem editor prévio para o jogador Free/Premium selecionar GPs na criação da carreira.

### 4. Painel Administrativo Existente (`/adm`)

- **Página `src/pages/AdminPage.tsx` (10.409 linhas):**
  - Protegida por `ProtectedRoute` verificando `user.role === 'admin'`.
  - Painéis existentes:
    1. _AdminUsersPanel:_ Listagem de usuários da coleção `users`, toggle de `role` (`admin` / `user`), toggle de `is_disabled` (suspensão) e listagem de eventos da `access_log`.
    2. _Tuning Regulatório:_ `AdminEngineWearTuning`, `AdminAeroWearTuning`, `AdminRookieQuotaTuning`, `AdminSuperlicenceTuning`.
    3. _AdminCalendarsPanel:_ Publicação e ativação de calendários oficiais canônicos na coleção `official_calendars`.
  - _Vulnerabilidade de Autorização Server-Side nas Configurações:_ As tabelas de tuning (ex.: `engine_wear_config`, `aero_wear_config`) foram criadas com regras onde `createRule/updateRule` exigem `@request.auth.role = 'admin'` ou apenas `@request.auth.id != ""`. Como o PocketBase não valida o papel de forma estrita em todas as tabelas auxiliares, a governança depende da correção da migração `0031`.

### 5. Motor Esportivo e Autoridade de Execução

- O motor de simulação (TL1, TL2, TL3, Quali Q1/Q2/Q3, Sprint, GP e corridas interativas ao vivo) roda **client-side** no navegador do jogador (`src/services/raceInteractiveEngine.ts`, `src/services/raceEngine.ts`, `src/services/weekendStateService.ts`).
- O PocketBase atua como _Store de Persistência com Idempotência Transacional_:
  - Ao finalizar etapas e rodadas, o frontend despacha mutações gravando no catálogo `career_receipts` com chave de idempotência (`idempotency_key = career_id:action:scope`).
  - As hooks de backend em `pocketbase/hooks/` (ex.: `race_live_pipeline.js`, `financial_integrity.js`, `rd_pipeline.js`, `facility_pipeline.js`) atuam via `$app.onModelBeforeCreate("career_receipts")` e `$app.onModelAfterCreate("career_receipts")`, auditando integridade financeira, teto de gastos e integridade de estado.
  - **Impacto para a regra de negócio:** Garantir paridade absoluta entre Free e Premium é viável e direto, pois o motor esportivo utiliza as mesmas classes de física e seeds determinísticas (`master_seed`), sem qualquer injeção de modificador por status de plano.

---

## SEÇÃO B — MATRIZ DE PLANOS E VIABILIDADE TÉCNICA

Princípio inviolável: **FREEMIUM SEM PAY-TO-WIN**. Nenhuma probabilidade de quebra, desgaste de PU, aerodinâmica, chuva, IA adversária ou finanças pode ser alterada pelo plano do jogador.

| Recurso / Dimensão                     | Plano FREE (R$ 0,00)                                                      | Plano PREMIUM (Mensal/Anual/Fundador)                       | Status Técnico Atual | O que Falta Desenvolver                                                                                                                                 |
| :------------------------------------- | :------------------------------------------------------------------------ | :---------------------------------------------------------- | :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Simulação de Corrida e Física**      | 100% Completa (todas as sessões, pneus, desgaste físico canônico)         | 100% Idêntica (Mesma física, mesma IA, sem pay-to-win)      | **EXISTENTE**        | Nada. O motor já é estritamente neutro e determinístico.                                                                                                |
| **Mercado, Finanças e Academia**       | Acesso total a transferências, teto orçamentário, F2/F3 e pilotos de base | Acesso idêntico ao Free (sem bônus financeiro ou vantagens) | **EXISTENTE**        | Nada. Garantido por integridade de regras esportivas.                                                                                                   |
| **Cota de Carreiras Ativas**           | **1 Carreira Ativa**                                                      | **Até 5 Carreiras Ativas**                                  | **PARCIAL**          | Atualmente o código fixa `MAX_ACTIVE_CAREERS = 3` no front (`careerLimits.ts`). Falta validar cota no PocketBase via hook antes de salvar em `careers`. |
| **Criação de Universo Custom**         | Apenas Universo Oficial Canônico (`standard`)                             | Permissão para `custom` (edição prévia de parâmetros)       | **PARCIAL**          | Campo `universe_type` existe em `careers`, mas `CreateCareerPage` não bloqueia a escolha por plano.                                                     |
| **Edição de Nomes (Equipes/Pilotos)**  | Bloqueado (nomes oficiais canônicos fixos)                                | Liberado no save do universo customizado                    | **FUTURA**           | Falta criar estrutura de sobrescrita de catálogo (`custom_universe_overrides`) ou salvar JSON sanitizado na carreira.                                   |
| **Distribuição Inicial de Pilotos**    | Alinhamento canônico oficial 2024                                         | Escolha/Draft livre entre as 11 equipes no início           | **FUTURA**           | Atualmente o `lineupResolver` amarra os pilotos de 2024 fixos. Exige modal de atribuição prévia na criação de carreira custom.                          |
| **Ajuste de Força das Equipes**        | Padrão FIA (1.0x em todas as métricas)                                    | Ajuste de ±15% no `managed_team_power_factor`               | **PARCIAL**          | Coluna existe em `careers`. Falta componente de ajuste deslizante na tela de criação de carreira custom.                                                |
| **Personalização Visual / Cores**      | Identidade padrão canônica oficial                                        | Paletas e acabamentos customizados de chassi/capacete       | **FUTURA**           | Exige assets dinâmicos ou seletor de paleta CSS no `TeamHubPage`.                                                                                       |
| **Cenários Históricos / Alternativos** | Não disponível                                                            | Futuro (quando homologado pelo produto)                     | **FUTURA**           | Conteúdo temático para sprints de produto posteriores.                                                                                                  |

---

## SEÇÃO C — MATRIZ DE USUÁRIOS, FUNÇÕES E PREVENÇÃO DE ESCALAÇÃO DE PRIVILÉGIOS

### 1. Desacoplamento Arquitetural Obrigatório

Para evitar brechas de segurança graves, o sistema divide a identidade em duas dimensões completamente independentes:

1. **Função do Sistema (`Role` de Acesso ao ADM):**
   - `OWNER`: Dono do sistema. Acesso irrestrito a `/adm`, concessão manual de benefícios, auditoria, configurações de simulação e suspensão de contas.
   - `PLAYER`: Jogador regular. Sem qualquer permissão em rotas administrativas. Pode ser Free ou Premium.
   - `SUPPORT` (Estruturado para o futuro): Atendimento ao jogador, visualização de logs e diagnóstico sem autorização para alterar parâmetros do simulador ou criar outros administradores.
2. **Entitlements de Plano Comercial:**
   - `FREE`: Sem registro de assinatura ativa ou cortesia vigente.
   - `PREMIUM`: Assinante Mensal, Assinante Anual, Oferta Fundador, Beta Tester (14 dias) ou Cortesia Administrativa concedida pelo OWNER.

> **Regra de Ouro:** A aquisição de uma assinatura ou a ativação de um código promocional **NUNCA** altera a coluna `role` do usuário. `role` é imutável via API pública de jogadores.

### 2. Matriz de Autorização (Operações × Perfis)

| Operação                          | PLAYER (Free) | PLAYER (Premium) |   SUPPORT (Futuro)   | OWNER (Admin) |
| :-------------------------------- | :-----------: | :--------------: | :------------------: | :-----------: |
| Jogar simulação de GP / Corrida   |      Sim      |       Sim        |         Sim          |      Sim      |
| Criar Carreira 1                  |      Sim      |       Sim        |         Sim          |      Sim      |
| Criar Carreiras 2 a 5             |    **Não**    |     **Sim**      | Sim (se tiver plano) |      Sim      |
| Criar Universo Customizado        |    **Não**    |     **Sim**      | Sim (se tiver plano) |      Sim      |
| Gerenciar própria conta e senha   |      Sim      |       Sim        |         Sim          |      Sim      |
| Acessar Painel `/adm`             | **Bloqueado** |  **Bloqueado**   | **Leitura Parcial**  |   **Total**   |
| Alterar Tuning Regulatório FIA    | **Bloqueado** |  **Bloqueado**   |    **Bloqueado**     |    **Sim**    |
| Conceder Benefício Premium Manual | **Bloqueado** |  **Bloqueado**   |    **Bloqueado**     |    **Sim**    |
| Suspender / Reativar Jogador      | **Bloqueado** |  **Bloqueado**   |    **Bloqueado**     |    **Sim**    |

### 3. Análise de Risco de Escalação de Privilégios e Mitigações

- **Risco 1: Payload Tampering no Signup ou Update de Usuário (`role = 'admin'`):**
  - _Estado Atual:_ Na migração `0031_users_role_access_log.js`, a regra de criação de usuário era aberta ou semi-aberta.
  - _Mitigação Obrigatória (PocketBase):_
    1. A regra de `createRule` na coleção `users` deve forçar a criação como `PLAYER`.
    2. A regra de `updateRule` na coleção `users` deve proibir que `@request.data.role` seja informado pelo próprio usuário:
       `@request.auth.id = id && @request.data.role:isset = false && @request.data.is_disabled:isset = false`
    3. Alteração de `role` e `is_disabled` só pode ser executada por usuários autenticados onde `@request.auth.role = 'OWNER'` (ou 'admin' na compatibilidade transitória).
- **Risco 2: Modificação Local de Estado no Frontend (DevTools):**
  - O jogador pode abrir o console do navegador e alterar o objeto `user.role = 'admin'` ou `user.plan = 'PREMIUM'`.
  - _Mitigação:_ O frontend usa as flags apenas para renderização de telas e menus. Qualquer chamada de API protegida (criar carreira além da cota, salvar universo custom, publicar calendário) é interceptada e validada no PocketBase por regras de RLS e hooks server-side. Se a validação falhar, o PocketBase retorna HTTP 403 Forbidden.
- **Risco 3: Remoção Acidental do Último OWNER:**
  - O sistema deve possuir uma hook `users_prevent_orphan_owner.js` que impede a alteração de `role` ou exclusão de um usuário se ele for o único com papel `OWNER`.

---

## SEÇÃO D — MODELO DE DADOS PROPOSTO (MIGRAÇÃO 0039+)

O modelo foi projetado para **estender** a base atual sem duplicar nem quebrar as coleções existentes (`users`, `access_log`, `career_receipts`, `careers`).

```
+----------------------------------------------------------------------------------------------------+
|                                      users (coleção nativa auth)                                   |
| - id, email, name, avatar, role ('OWNER'|'PLAYER'|'SUPPORT'), is_disabled (bool), last_login_at    |
+---------------------------------+----------------------------------+-------------------------------+
                                  | 1                                | 1
                                  |                                  |
                                  | N                                | N
+---------------------------------v--------------+ +-----------------v-------------------------------+
|             billing_subscriptions              | |                 user_entitlements               |
| - id                                           | | - id                                            |
| - user_id (relation -> users)                  | | - user_id (relation -> users)                   |
| - plan_id (text: 'premium_monthly'|'annual'..) | | - feature_key (text: 'max_careers'|'custom_uni')|
| - status ('ACTIVE'|'CANCELED_GRACE'|'EXPIRED') | | - value_num (int: ex. 5)                        |
| - current_period_start (datetime)              | | - value_bool (bool: ex. true)                   |
| - current_period_end (datetime)                | | - source ('SUBSCRIPTION'|'ADMIN_GRANT'|'BETA')  |
| - provider ('STRIPE'|'ASAAS'|'MANUAL')         | | - expires_at (datetime, nulo se ilimitado)      |
| - provider_subscription_id (text)              | | - grant_id (relation -> admin_entitlement_grants)|
| - cancel_at_period_end (bool)                  | | - is_active (bool)                              |
+------------------------------------------------+ +-----------------^-------------------------------+
                                                                     | 1
                                                                     |
                                                                     | N
+------------------------------------------------+ +-----------------+-------------------------------+
|                 admin_audit_log                | |            admin_entitlement_grants             |
| - id                                           | | - id                                            |
| - actor_user_id (relation -> users)            | | - target_user_id (relation -> users)            |
| - action ('GRANT_ENTITLEMENT'|'SUSPEND_USER'..)| | - granted_by_user_id (relation -> users)        |
| - target_entity ('users'|'subscriptions')      | | - benefit_type ('PREMIUM_MONTHLY'|'BETA_14D'..) |
| - target_id (text)                             | | - duration_days (int)                           |
| - reason (text: justificativa obrigatória)     | | - starts_at (datetime)                          |
| - payload_before (json)                        | | - expires_at (datetime)                         |
| - payload_after (json)                         | | - status ('ACTIVE'|'REVOKED'|'EXPIRED')         |
| - ip_address (text)                            | | - reason (text, justificativa de auditoria)     |
| - created (autodate)                           | | - created / updated                             |
+------------------------------------------------+ +-------------------------------------------------+
```

### Detalhamento das Novas Coleções

#### 1. `billing_plans` (Catálogo Comercial - Base)

- `id` (text): `free`, `premium_monthly`, `premium_annual`, `premium_founder`
- `name` (text): Nome amigável do plano
- `price_brl_cents` (number): Preço em centavos (ex: 1290 para R$ 12,90; 9990 para R$ 99,90)
- `billing_interval` (select: `MONTH`, `YEAR`, `ONCE`)
- `max_careers` (number): 1 (Free) ou 5 (Premium)
- `custom_universe_allowed` (bool): false (Free) ou true (Premium)
- `is_public` (bool): Visibilidade na vitrine comercial

#### 2. `billing_subscriptions` (Vigência de Assinaturas)

- `user_id` (relation -> `users`, cascadeDelete: false)
- `plan_id` (relation -> `billing_plans`)
- `status` (select: `ACTIVE`, `CANCELED_GRACE`, `EXPIRED`, `SUSPENDED`)
- `current_period_start` (date)
- `current_period_end` (date) — Momento exato em que expira a cobertura paga
- `cancel_at_period_end` (bool) — Se cancelado, permanece com benefícios até `current_period_end`
- `provider` (select: `MANUAL`, `STRIPE`, `ASAAS`, `INTERNAL`)
- `provider_customer_id` (text)
- `provider_subscription_id` (text)
- _API Rules:_ List/View: `@request.auth.id = user_id || @request.auth.role = 'OWNER'`. Create/Update/Delete: Bloqueado via API de cliente (apenas hooks e chamadas de sistema).

#### 3. `user_entitlements` (Tabela Rápida de Direitos Efetivos)

- Serve como consulta instantânea de autorização para o PocketBase e frontend.
- `user_id` (relation -> `users`)
- `feature_key` (text): `MAX_CAREERS`, `CUSTOM_UNIVERSE`, `CUSTOM_TEAMS_EDIT`
- `value_num` (number): 1 ou 5
- `value_bool` (bool): true ou false
- `source` (select: `DEFAULT_FREE`, `SUBSCRIPTION`, `ADMIN_COURTESY`, `BETA_TESTER`)
- `grant_id` (relation -> `admin_entitlement_grants`, opcional)
- `expires_at` (date, null se vitalício ou regido por assinatura ativa)
- `is_active` (bool)
- _Índices:_ `idx_entitlement_lookup (user_id, feature_key, is_active)`

#### 4. `admin_entitlement_grants` (Concessões Administrativas Manuais)

- Registra cortesias e concessões sem gerar receita contábil falsa.
- `target_user_id` (relation -> `users`)
- `granted_by_user_id` (relation -> `users`) — Identifica o OWNER que concedeu
- `benefit_type` (select: `PREMIUM_COURTESY`, `BETA_TESTER_14D`, `FOUNDER_COMPENSATION`)
- `starts_at` (date)
- `expires_at` (date)
- `duration_days` (number)
- `status` (select: `ACTIVE`, `REVOKED`, `EXPIRED`)
- `reason` (text, min: 10 chars) — Justificativa obrigatória auditada
- `revoked_by_user_id` (relation -> `users`, opcional)
- `revocation_reason` (text, opcional)
- _API Rules:_ Somente `@request.auth.role = 'OWNER'`.

#### 5. `admin_audit_log` (Trilha Imutável de Auditoria de Gestão)

- `actor_user_id` (relation -> `users`)
- `action` (select: `GRANT_ENTITLEMENT`, `REVOKE_ENTITLEMENT`, `SUSPEND_USER`, `REACTIVATE_USER`, `CHANGE_USER_ROLE`)
- `target_user_id` (relation -> `users`)
- `reason` (text)
- `payload_before` (json)
- `payload_after` (json)
- `ip_address` (text)
- _Regras de Integridade:_ Tabela exclusivamente de inserção contínua (Append-Only). `updateRule = null`, `deleteRule = null`.

---

## SEÇÃO E — CONTRATOS FUNCIONAIS E VERIFICAÇÕES SERVER-SIDE

Para garantir que o frontend não seja a autoridade final, todas as regras de negócio críticas devem ser protegidas por hooks no diretório `pocketbase/hooks/`.

### 1. Hook `careers_entitlement_guard.js` (Criação de Carreira)

Intercepta a criação de novos saves no PocketBase:

```javascript
// Intercepta a criação na coleção careers
$app.onModelBeforeCreate('careers', (e) => {
  const authUser = e.model.get('user_id')
  if (!authUser) {
    throw new ForbiddenError('Carreira deve pertencer a um usuário autenticado.')
  }

  // 1. Verificar se usuário está suspenso
  const user = $app.findRecordById('users', authUser)
  if (user.getBool('is_disabled')) {
    throw new ForbiddenError('Conta suspensa. Criação de carreiras desabilitada.')
  }

  // 2. Resolver cota máxima efetiva do usuário
  let maxAllowed = 1 // Padrão Free
  const activeSub = $app.findRecordsByFilter(
    'billing_subscriptions',
    `user_id = '${authUser}' && (status = 'ACTIVE' || status = 'CANCELED_GRACE') && current_period_end > '${new Date().toISOString()}'`,
    '-created',
    1,
  )

  const activeGrant = $app.findRecordsByFilter(
    'admin_entitlement_grants',
    `target_user_id = '${authUser}' && status = 'ACTIVE' && expires_at > '${new Date().toISOString()}'`,
    '-created',
    1,
  )

  if (activeSub.length > 0 || activeGrant.length > 0) {
    maxAllowed = 5 // Cota Premium
  }

  // 3. Contar carreiras atuais existentes do usuário
  const totalCareers = $app.findRecordsByFilter('careers', `user_id = '${authUser}'`).length

  if (totalCareers >= maxAllowed) {
    throw new ForbiddenError(
      `Limite de carreiras atingido (${totalCareers}/${maxAllowed}). Faça upgrade para Premium para ter até 5 carreiras.`,
    )
  }

  // 4. Validar Universo Customizado
  const universeType = e.model.getString('universe_type')
  if (universeType === 'custom' && maxAllowed < 5) {
    throw new ForbiddenError('Universos customizados são exclusivos do plano Premium.')
  }
})
```

### 2. Ciclo de Vida: Regras de Expiração e Vencimento

- **Cenário A: Vencimento ou Cancelamento do Premium:**
  1. O usuário é rebaixado logicamente para a condição `FREE`.
  2. **Nenhuma carreira é deletada.** O sistema preserva 100% dos dados.
  3. Se o usuário possuía 4 carreiras ativas (quando era Premium):
     - Todas as 4 carreiras continuam acessíveis e **100% jogáveis**.
     - Caso alguma carreira possua universo personalizado criado na época Premium, ela **continua jogável normalmente**.
     - A tentativa de criar uma **5ª carreira** ou uma nova carreira é **bloqueada** (pois `totalCareers (4) >= maxAllowed (1)`).
     - Novas edições de parâmetros de universo ficam travadas.
- **Cenário B: Renovação Posterior da Assinatura:**
  - O status volta para `ACTIVE`, o entitlement é estendido e o limite de até 5 carreiras é restaurado instantaneamente, sem perda de saves.
- **Cenário C: Suspensão Administrativa de Conta:**
  - Diferente do cancelamento comercial, a suspensão via `is_disabled = true` invalida a sessão do usuário.
  - O hook global `$app.onRecordBeforeRequest` rejeita imediatamente qualquer requisição de leitura ou gravação de um usuário marcado como desativado.

---

## SEÇÃO F — DESENHO DA EVOLUÇÃO DO PAINEL ADM (`/adm`)

O painel deve manter a identidade visual do jogo (Dark mode esportivo, paleta grafite/preto/vermelho `#e10600`, bordas sutis `border-zinc-800` e tipografia técnica monoespaçada para métricas).

```
+----------------------------------------------------------------------------------------------------+
|  APEX GP MANAGER 2.0  ///  PAINEL DE GOVERNANÇA E OPERAÇÕES                             [OWNER]    |
+--------------------+-------------------------------------------------------------------------------+
|  NAVEGAÇÃO         |  VISÃO GERAL DO PRODUTO (MÉTRICAS CONSOLIDADAS)                               |
|                    |  +--------------------+ +--------------------+ +--------------------+         |
|  [>] Visão Geral   |  | Total Jogadores    | | Assinantes Ativos  | | Carreiras Criadas  |         |
|  [ ] Usuários      |  | 1.420              | | 185 (13%)          | | 2.104              |         |
|  [ ] Concessões    |  +--------------------+ +--------------------+ +--------------------+         |
|  [ ] Auditoria     |                                                                               |
|  [ ] Regulação     |  GESTÃO DE USUÁRIOS E BENEFÍCIOS                                              |
|  [ ] Calendários   |  Filtro: [ Nome ou E-mail... ]  Status: [ Todos v ]  Plano: [ Todos v ]       |
|  [ ] Diagnóstico   |  +-------------------------------------------------------------------------+  |
|                    |  | Usuário        | Role   | Plano Vigente | Origem / Fim   | Carreiras| Ações|  |
|                    |  |----------------|--------|---------------|----------------|----------|------|  |
|                    |  | ayrton@apex.io | PLAYER | PREMIUM       | STRIPE (28d)   | 4 / 5    | [..] |  |
|                    |  | niki@apex.io   | PLAYER | PREMIUM (Cort)| OWNER (14d)    | 2 / 5    | [..] |  |
|                    |  | max@apex.io    | PLAYER | FREE          | -              | 1 / 1    | [..] |  |
|                    |  +-------------------------------------------------------------------------+  |
+--------------------+-------------------------------------------------------------------------------+
```

### Componentes Existentes e Novos:

- `AdminUsersPanel.tsx` (Existente): Expandir para exibir o plano vigente calculado, a data de expiração, a quantidade real de carreiras do jogador e botão para "Conceder Cortesia Premium".
- `AdminGrantModal.tsx` (Novo Componente): Modal com confirmação em duas etapas para conceder benefício (duração em dias, tipo de concessão e campo de justificativa obrigatório com no mínimo 10 caracteres).
- `AdminAuditTable.tsx` (Novo Componente): Exibição paginada dos registros da tabela `admin_audit_log`, com busca por ator, alvo e data.
- **Segurança Reforçada para o OWNER:**
  - Bloqueio na interface e no PocketBase de exclusão do próprio usuário OWNER logado.
  - Impede que o último usuário com perfil `OWNER` seja rebaixado para `PLAYER`.

---

## SEÇÃO G — SISTEMA ENXUTO DE MÉTRICAS DE PRODUTO

O sistema de telemetria deve ser estritamente analítico e enxuto, sem coletar dados sensíveis adicionais e sem introduzir chamadas síncronas bloqueantes no loop da simulação de corrida.

| Métrica                               | Definição / Objetivo                                    | Fonte de Dados Existente                             | Exige Coleta Nova?       |
| :------------------------------------ | :------------------------------------------------------ | :--------------------------------------------------- | :----------------------- |
| **Cadastros Totais**                  | Total histórico de usuários registrados                 | `users` (total de registros)                         | Não                      |
| **Ativos 7D / 30D (WAU / MAU)**       | Usuários únicos que se logaram nos últimos 7 ou 30 dias | `access_log` (`event = 'LOGIN'`)                     | Não                      |
| **Retenção D1 / D7 / D30**            | % de novos usuários que voltam após 1, 7 e 30 dias      | `users.created` cruzado com `access_log`             | Não                      |
| **Carreiras Criadas / Ativas**        | Volume de saves e engajamento inicial                   | `careers` (contagem agrupada por `user_id`)          | Não                      |
| **Primeiro GP Concluído**             | Funil de onboarding da simulação                        | `career_receipts` (`action_type = 'RACE_COMPLETED'`) | Não                      |
| **Primeira Temporada Concluída**      | Retenção profunda de ciclo de campeonato                | `seasons` (`status = 'COMPLETED'`)                   | Não                      |
| **Taxa de Conversão Free -> Premium** | % de jogadores da base que assinaram                    | `billing_subscriptions` / `users`                    | Sim (via novas coleções) |
| **Cancelamentos / Churn Rate**        | % de assinaturas que cancelaram no período              | `billing_subscriptions.cancel_at_period_end`         | Sim (via novas coleções) |
| **Uso de Customização Premium**       | Proporção de universos customizados criados             | `careers` (`universe_type = 'custom'`)               | Não                      |

---

## SEÇÃO H — ESPECIFICAÇÃO DOS 12 TESTES DE ACEITE OBRIGATÓRIOS

Os testes abaixo foram formalmente elaborados para a suíte de testes de aceitação comercial (executável sem alterar saves reais de jogadores):

1. **TESTE 01 — Cota Free (Tentativa de 2ª Carreira):**
   - _Ação:_ Usuário com perfil Free e 1 carreira ativa tenta criar a 2ª carreira.
   - _Resultado Esperado:_ Botão desabilitado na UI; se despachado via API direta, PocketBase hook rejeita com HTTP 403 Forbidden.
2. **TESTE 02 — Cota Premium (Até 5 Carreiras):**
   - _Ação:_ Usuário com Premium ativo cria consecutivamente carreiras até a 5ª. Ao tentar a 6ª, é bloqueado.
   - _Resultado Esperado:_ Criação autorizada até a 5ª; na 6ª, rejeição segura informando o teto do plano.
3. **TESTE 03 — Barreira Free na Personalização de Universo:**
   - _Ação:_ Usuário Free envia payload com `universe_type = 'custom'` ou `managed_team_power_factor != 1.0`.
   - _Resultado Esperado:_ Hook do PocketBase bloqueia a criação e retorna erro de benefício restrito.
4. **TESTE 04 — Isolamento de Função (Premium sem ADM):**
   - _Ação:_ Usuário assinante Premium tenta acessar a rota `/adm` ou consultar endpoints administrativos.
   - _Resultado Esperado:_ Redirecionamento para a Home no frontend e HTTP 403 nas coleções restritas.
5. **TESTE 05 — Blindagem contra Manipulação de Front (DevTools Tampering):**
   - _Ação:_ Usuário manipula o estado local do React para simular `role: 'OWNER'` e faz POST em tabela protegida.
   - _Resultado Esperado:_ O PocketBase avalia o token JWT assinado no servidor e recusa a operação com HTTP 403.
6. **TESTE 06 — Integridade na Expiração (Não Exclusão de Saves):**
   - _Ação:_ Simular término do período de vigência de uma assinatura de usuário com 4 carreiras.
   - _Resultado Esperado:_ Nenhuma linha em `careers` é excluída; status passa a Free; criação de novas carreiras é bloqueada.
7. **TESTE 07 — Jogabilidade Perpétua de Universo Customizado Pré-existente:**
   - _Ação:_ Usuário ex-Premium joga um GP em carreira com universo customizado criada antes da expiração.
   - _Resultado Esperado:_ A corrida simula com perfeição; recibos são gravados; apenas novas carreiras custom ficam travadas.
8. **TESTE 08 — Restauração Automática por Renovação:**
   - _Ação:_ Nova vigência é cadastrada para usuário rebaixado.
   - _Resultado Esperado:_ O usuário volta imediatamente a usufruir de até 5 carreiras e criação de universos sem tocar nos dados antigos.
9. **TESTE 09 — Concessão Administrativa sem Impacto em Receita:**
   - _Ação:_ O OWNER concede 30 dias de cortesia Premium pelo painel de ADM.
   - _Resultado Esperado:_ O usuário recebe o entitlement ativo; nenhum registro é gerado na tabela de transações financeiras/receita.
10. **TESTE 10 — Revogação de Sessão em Conta Suspensa:**
    - _Ação:_ OWNER marca `is_disabled = true` em um usuário ativo.
    - _Resultado Esperado:_ O próximo envio de recibo ou carregamento de página do jogador é imediatamente negado pelo servidor, forçando logout.
11. **TESTE 11 — Idempotência de Concessões e Renovação:**
    - _Ação:_ Disparo em lote de requisições repetidas de concessão com a mesma chave de idempotência.
    - _Resultado Esperado:_ Uma única concessão é processada; duplicidades são descartadas com segurança.
12. **TESTE 12 — Paridade Matemática Absoluta do Motor Esportivo:**
    - _Ação:_ Executar simulação de um mesmo GP (mesma pista, mesmo grid, mesmos comandos de pit stop e mesma `master_seed`), uma vez em conta Free e uma vez em conta Premium.
    - _Resultado Esperado:_ Resultados de volta a volta, tempos de volta, ordem de chegada e desgaste de componentes exatamente idênticos no milésimo de segundo.

---

## SEÇÃO I — COMPARAÇÃO ESTRATÉGICA DE GATEWAYS: STRIPE × ASAAS

Para futura decisão comercial (sem implementar código nesta etapa):

| Critério                            | Stripe                                                         | Asaas                                                                                         |
| :---------------------------------- | :------------------------------------------------------------- | :-------------------------------------------------------------------------------------------- |
| **Foco Geográfico**                 | Internacional / Global                                         | Especialista no Mercado Brasileiro                                                            |
| **Métodos Nativos**                 | Cartão de Crédito Global, Apple Pay, Google Pay                | PIX Nativo (Instantâneo com QR Dinâmico), Boleto, Cartão Nacional                             |
| **Taxas no PIX**                    | Aproximadamente 1,19% por transação                            | Taxa fixa baixa (aprox. R$ 0,99 por PIX liquidado)                                            |
| **Recorrência no PIX**              | Complexa (PIX Automático em fase de expansão)                  | Robusta (cobrança e reenvio facilitado via API)                                               |
| **Retenção de Fraude / Chargeback** | Stripe Radar (Machine learning de ponta)                       | Antifraude padrão focado no varejo nacional                                                   |
| **Webhooks e Developer Experience** | Excelente documentação, CLI e SDKs oficiais                    | Boa documentação REST em português                                                            |
| **Recomendação Estratégica**        | Se o APEX GP focar em expansão global e cartões internacionais | **Ideal para o público brasileiro**, com adesão massiva ao PIX e menor custo de intermediação |

---

## SEÇÃO J — PLANO DE IMPLANTAÇÃO SEQUENCIAL

```
[ BLOCO 1: BASE DE ACESSO & ENTITLEMENTS ] (Recomendado para início)
Migração 0039: billing_plans, user_entitlements, admin_audit_log, admin_entitlement_grants
Hooks: careers_entitlement_guard.js, users_auth_guard.js
Testes: Testes 01, 02, 03, 04, 05, 10
                 |
                 v
[ BLOCO 2: EVOLUÇÃO DO PAINEL ADM ]
Interface: Gestão de Usuários com busca, concessão de cortesia, auditoria e métricas
Validações: Impede rebaixamento do último OWNER, confirmação com justificativa
                 |
                 v
[ BLOCO 3: EXPERIÊNCIA DE UPGRADE & VITRINE DE PRODUTO ]
Frontend: Modais informativos de planos, comparativo Free x Premium sem pay-to-wall agressivo
Sinalização de benefícios na tela de criação de carreira
                 |
                 v
[ BLOCO 4: INFRAESTRUTURA DE COBRANÇA (FUTURO) ]
Integração de Webhooks seguros e idempotentes com gateway escolhido (Stripe ou Asaas)
Automação de conciliação financeira
```

---

## SEÇÃO K — DECISÕES PENDENTES QUE EXIGEM APROVAÇÃO DO DONO

Antes de iniciar qualquer código ou migração no Bloco 1, o dono do produto deve validar formalmente:

1. **Preços e Ciclos de Faturamento:** Homologar se a grade definitiva será R$ 12,90/mês, R$ 99,90/ano e R$ 79,90/ano (Fundador).
2. **Período de Cortesia Beta Tester:** Confirmar se novos usuários participantes da fase beta receberão 14 dias automáticos de benefícios Premium logo após o cadastro inicial.
3. **Gateway de Preferência:** Decidir se a prioridade inicial de faturamento será voltada ao público nacional via Asaas (com foco em PIX) ou internacional via Stripe.

---

## PRIMEIRA IMPLEMENTAÇÃO RECOMENDADA (PROPOSTA APEX-COMMERCIAL-02)

A primeira etapa recomendada para execução técnica é o **BLOCO 1 (Governança, Entitlements e Proteção de Cotas)**:

- Criação da migração `0039_commercial_entitlements.js` com as tabelas de planos, direitos de acesso e concessões manuais.
- Implementação dos hooks server-side no PocketBase para travar a cota de carreiras (1 para Free, até 5 para Premium) e garantir que a suspensão de usuários tenha efeito instantâneo.
- Implementação da proteção do papel `OWNER`.

**Status Atual:** Conforme instrução expressa desta rodada, **nenhum código ou migração de banco foi executado**. O projeto encontra-se limpo, íntegro e aguardando aprovação para os próximos passos.
