/**
 * APEX GP MANAGER 2.0 — FIN-02A-PB-GATE-01
 * Relatório e Diagnóstico Técnico da Infraestrutura PocketBase para Transição Anual
 *
 * Objetivo: Avaliar se existe ambiente PocketBase isolado com comprovação de fronteiras
 * de segurança, capaz de executar a transição anual canônica real (teamManagementService.closeAndTransitionSeason)
 * sem risco de acessar, modificar ou corromper dados de produção.
 */

export interface PocketBaseGateVerificationCheck {
  id: string
  name: string
  verified: boolean
  isolated: boolean
  details: string
  evidence: Record<string, unknown>
}

export interface PocketBaseGateDiagnosticReport {
  taskId: 'FIN-02A-PB-GATE-01'
  status: 'BLOCKED_NO_ISOLATED_POCKETBASE'
  isolatedEnvironmentAvailable: false
  executedAt: string
  productionDataProtected: true
  checks: {
    connectionConfiguration: PocketBaseGateVerificationCheck
    instanceAvailability: PocketBaseGateVerificationCheck
    authenticationAndPermissions: PocketBaseGateVerificationCheck
    requiredCollections: PocketBaseGateVerificationCheck
    rollbackAndSafeCleanup: PocketBaseGateVerificationCheck
    serviceDependencies: PocketBaseGateVerificationCheck
  }
  missingRequirements: string[]
  remediationPlan: string[]
  nextTechnicalStep: string
}

/**
 * Diagnóstico canônico da infraestrutura PocketBase para a tarefa FIN-02A-PB-GATE-01
 */
export const POCKETBASE_GATE_DIAGNOSTIC_REPORT: PocketBaseGateDiagnosticReport = {
  taskId: 'FIN-02A-PB-GATE-01',
  status: 'BLOCKED_NO_ISOLATED_POCKETBASE',
  isolatedEnvironmentAvailable: false,
  executedAt: '2026-10-21T02:00:00.000Z',
  productionDataProtected: true,
  checks: {
    connectionConfiguration: {
      id: 'CHECK-01-CONN',
      name: 'Configuração das conexões PocketBase no projeto',
      verified: true,
      isolated: false,
      details:
        'O projeto possui um único cliente PocketBase instanciado globalmente em `src/lib/pocketbase/client.ts` apontando para import.meta.env.VITE_POCKETBASE_URL. Não existe chave de ambiente secundária para testes (como VITE_POCKETBASE_TEST_URL) nem suporte a multi-tenant por URL no cliente.',
      evidence: {
        clientPath: 'src/lib/pocketbase/client.ts',
        singleton: 'pb = new PocketBase(import.meta.env.VITE_POCKETBASE_URL)',
        autoCancellation: false,
      },
    },
    instanceAvailability: {
      id: 'CHECK-02-INSTANCE',
      name: 'Disponibilidade de banco ou instância exclusiva para testes',
      verified: true,
      isolated: false,
      details:
        'Não há banco de dados ou instância PocketBase separada/exclusiva provisionada no ambiente. Existe apenas a instância live de produção do Skip Cloud, contendo os registros do jogador real (carreira 3d5g9h2esk65u3r "Minha Era na Fórmula", temporada 2026 round 3, saldo de US$ 35M, componentes e recibos canônicos).',
      evidence: {
        activeProductionUser: '9benxw065hucpqj (m.blasques@multi.br.com)',
        activeProductionCareer: '3d5g9h2esk65u3r ("Minha Era na Fórmula")',
        activeProductionSeason: 'fpa7yp04mysvng8 (2026, status: IN_PROGRESS, current_round: 3)',
        activeProductionCash: 35_000_000,
        activeProductionComponents: '22 componentes físicos instalados no Carro 1 e Carro 2',
      },
    },
    authenticationAndPermissions: {
      id: 'CHECK-03-AUTH',
      name: 'Autenticação e permissões de teste',
      verified: true,
      isolated: false,
      details:
        'A migração 0032_career_collections_rls.js impõe regras rígidas de Row-Level Security (@request.auth.id != "" && user_id = @request.auth.id) em todas as coleções de carreira. O orquestrador em modo PocketBase exige sessão ativa (pb.authStore.record?.id). Executar testes no banco atual exigiria autenticar como o usuário de produção ou criar um usuário teste dentro do banco de produção, violando as fronteiras de segurança estabelecidas pela especificação.',
      evidence: {
        rlsRuleAuthOwner: "@request.auth.id != '' && user_id = @request.auth.id",
        affectedCollections: [
          'careers',
          'career_state',
          'career_receipts',
          'seasons',
          'season_events',
          'car_components',
          'rd_projects',
          'facility_projects',
          'team_technical_state',
          'driver_contracts',
          'driver_negotiations',
          'driver_career_records',
        ],
        productionUserRole: 'admin',
      },
    },
    requiredCollections: {
      id: 'CHECK-04-COLLECTIONS',
      name: 'Coleções necessárias para transição anual',
      verified: true,
      isolated: false,
      details:
        'Todas as 5 coleções obrigatórias (career_receipts, seasons, car_components, careers e career_state) existem e estão operacionais com esquemas e índices estritos. Contudo, residem integralmente no mesmo banco de dados de produção.',
      evidence: {
        collectionsChecked: [
          { name: 'career_receipts', exists: true, indexes: ['idx_career_receipts_key (unique)'] },
          { name: 'seasons', exists: true, indexes: ['idx_seasons_career_year (unique)'] },
          {
            name: 'car_components',
            exists: true,
            indexes: ['idx_car_comp_serial', 'idx_car_comp_career_year_status'],
          },
          { name: 'careers', exists: true, indexes: ['idx_careers_user'] },
          { name: 'career_state', exists: true, indexes: ['idx_career_state_career (unique)'] },
        ],
      },
    },
    rollbackAndSafeCleanup: {
      id: 'CHECK-05-CLEANUP',
      name: 'Possibilidade de executar rollback ou limpeza segura',
      verified: true,
      isolated: false,
      details:
        'Como as coleções de produção utilizam restrições de unicidade globais (idx_seasons_career_year, idx_career_receipts_key, idx_car_comp_serial), qualquer escrita real concorre com os dados de produção. Conforme estipulado na especificação do GATE: "não considerar coleções com prefixo de teste dentro do banco de produção como isolamento suficiente sem comprovação das fronteiras de segurança". Não há garantia de rollback atômico sem risco de resíduos se o processo for interrompido.',
      evidence: {
        uniqueConstraints: [
          'idx_seasons_career_year (career_id + year)',
          'idx_career_receipts_key (idempotency_key)',
          'idx_car_comp_serial (physical_serial)',
        ],
        cleanupRisk: 'Interrupção no meio do teste pode deixar registros órfãos ou colidir chaves.',
      },
    },
    serviceDependencies: {
      id: 'CHECK-06-DEPS',
      name: 'Dependências de driverMarketService e officialCalendarService na transição',
      verified: true,
      isolated: false,
      details:
        'A transição real depende de: 1) officialCalendarService.getPublishedCalendar(nextYear) — atualmente existe apenas o calendário de 2026 (status PUBLISHED), e a busca por 2027 retorna vazio (utilizando fallback se não isolado); 2) driverMarketService.processMarketSeasonTransition chamando endpoint /backend/v1/market/apply-season-transition com mutações reais no banco; 3) rookieQuotaService.settleSeasonRookieQuotaFine executando débitos reais em career_state.',
      evidence: {
        calendar2026Published: true,
        calendar2027Published: false,
        driverMarketHookActive: true,
        financialIntegrityHookActive: true,
      },
    },
  },
  missingRequirements: [
    'Instância secundária de PocketBase dedicada exclusivamente para suíte de testes E2E (ex.: PocketBase de teste em porta separada ou contêiner de CI/staging).',
    'Variável de ambiente VITE_POCKETBASE_TEST_URL e/ou suporte no cliente `src/lib/pocketbase/client.ts` para chaveamento seguro de instância.',
    'Conta de serviço/usuário efêmero provisionada com credenciais restritas exclusivamente ao banco de teste.',
    'Calendário oficial homologado para a temporada 2027 cadastrado no banco de teste para validação de calendário congelado sem fallback.',
  ],
  remediationPlan: [
    '1. Manter todos os dados de produção 100% intocados e protegidos (nenhuma carreira, temporada ou componente descartável foi gravado no banco de produção).',
    '2. Registrar o status de bloqueio formal BLOCKED_NO_ISOLATED_POCKETBASE conforme a ETAPA 2 da especificação da tarefa.',
    '3. Preservar as suítes FIN-02A (REC-01..03 e ADAPTER-01..04) que executam com 100% de sucesso no IsolatedSeasonTransitionAdapter com snapshots duráveis e fronteira tipada.',
    '4. Quando a infraestrutura disponibilizar uma instância isolada dedicada de PocketBase, apontar o PocketBaseSeasonTransitionAdapter para essa instância e executar o teste mínimo de virada anual com dados descartáveis.',
  ],
  nextTechnicalStep:
    'Disponibilizar instância PocketBase de homologação/staging isolada com credenciais exclusivas, permitindo executar o teste mínimo de virada anual 2026->2027 com dados descartáveis e persistência remota real sem risco à produção.',
}
