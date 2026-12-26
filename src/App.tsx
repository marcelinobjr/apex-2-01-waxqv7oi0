import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Toaster } from '@/components/ui/toaster'
import { Toaster as Sonner } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider } from '@/contexts/AuthContext'
import ProtectedRoute from '@/components/ProtectedRoute'
import Layout from '@/components/Layout'
import Index from '@/pages/Index'
import NotFound from '@/pages/NotFound'
import { AdminPage } from '@/pages/AdminPage'
import { MyPlanPage } from '@/pages/MyPlanPage'
import { PublicCommercialPage } from '@/pages/PublicCommercialPage'
import { AuthPage, TokenPage } from '@/pages/AuthPages'
import LoginPage from '@/pages/LoginPage'
import SignupPage from '@/pages/SignupPage'
import {
  CircuitsPage,
  DriversPage,
  EnginesPage,
  StructuresPage,
  TeamsPage,
} from '@/pages/GamePages'
/* APEX-REDESIGN-01.07: /painel usa o novo Dashboard do Usuário (o Dashboard
 * genérico de GamePages permanece exportado e intacto). */
import DashboardPage from '@/pages/DashboardPage'
import { DriverAcademyPage } from '@/pages/DriverAcademyPage'
import CreateCareerWizard from '@/pages/CreateCareerPage'
import RapidCareerWizard from '@/pages/RapidCareerWizard'
import CustomCareerWizard from '@/pages/CustomCareerWizard'
import CareerBriefingPage from '@/pages/CareerBriefingPage'
import CareerModeSelectPage from '@/pages/CareerModeSelectPage'
import ChallengerPage from '@/pages/ChallengerPage'
import { CareersPage } from '@/pages/CareersPage'
import { TeamHubPage } from '@/pages/TeamHubPage'
import { TeamDriversPage } from '@/pages/TeamDriversPage'
import { TeamCarPage } from '@/pages/TeamCarPage'
import Garagem3dPage from '@/pages/Garagem3dPage'
import Corrida3DLabPage from '@/pages/Corrida3DLabPage'
import TyreEngineeringPage from '@/pages/TyreEngineeringPage'
import { TeamProjectsPage } from '@/pages/TeamProjectsPage'
import { TeamProjectsPageWrapper } from '@/pages/TeamProjectsPageWrapper'
import { TeamFacilitiesPage } from '@/pages/TeamFacilitiesPage'
import { TeamFinancesPage } from '@/pages/TeamFinancesPage'
import { SeasonPage } from '@/pages/SeasonPage'
import PaddockNewsPage from '@/pages/PaddockNewsPage'
import { OfficialResultPage } from '@/pages/OfficialResultPage'
import { StandaloneRaceLivePage } from '@/pages/RaceLivePage'
import { RaceLiveErrorBoundary } from '@/components/race/RaceLiveErrorBoundary'
import { PageErrorBoundary } from '@/components/PageErrorBoundary'
import { WeekendHubPage } from '@/pages/WeekendHubPage'
import { OfflineCareerPage } from '@/pages/OfflineCareerPage'
import { TransfersPage } from '@/pages/TransfersPage'
import AcademySeriesPage from '@/pages/AcademySeriesPage'
import FeederOverviewPage from '@/pages/FeederOverviewPage'
import FeederCategoryPage from '@/pages/FeederCategoryPage'
import { QaTesteAPage } from '@/pages/QaTesteAPage'
import { QaRoster4bPage } from '@/pages/QaRoster4bPage'
import DsGalleryPage from '@/pages/qa/DsDemoPanelPage'
import { Roster2028PreviewPage } from '@/pages/Roster2028PreviewPage'
import { SeasonRadarPage } from '@/pages/SeasonRadarPage'
/* UX-UNI-01A — Universo APEX / Grid da Temporada: leitura somenta-leitura dos
 * dados da carreira ativa (grid, busca, paginação, ficha da equipe). */
import { UniverseApexPage } from '@/features/universo-apex/UniverseApexPage'
/* APEX_21 / R01-R02 — Central de Carreira: ponto de partida da carreira ativa. */
import CareerCentralPage from '@/pages/CareerCentralPage'

const Protected = ({ children }: { children: React.ReactNode }) => (
  <ProtectedRoute>{children}</ProtectedRoute>
)

const ProtectedAdmin = ({ children }: { children: React.ReactNode }) => (
  <ProtectedRoute requireAdmin>{children}</ProtectedRoute>
)
export default function App() {
  // Nota ASSETS-01: a geração do manifesto de assets (scripts/generate_manifest.js)
  // é um passo de build/repositório e NÃO roda aqui — o app apenas consome assets
  // via src/lib/assets.ts / src/data/driverResolver.ts.
  return (
    <BrowserRouter>
      <TooltipProvider>
        <AuthProvider>
          <Toaster />
          <Sonner richColors />
          <Routes>
            <Route element={<Layout />}>
              <Route path="/" element={<Index />} />
              {/* APEX-REDESIGN-01.02: /login usa o novo visual aprovado;
                  APEX-REDESIGN-01.03: /signup usa o novo visual aprovado;
                  demais modos de auth (forgot/reset) permanecem no legado. */}
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route path="/verify-email" element={<TokenPage type="verify" />} />
              <Route path="/forgot-password" element={<AuthPage mode="forgot" />} />
              <Route path="/reset-password" element={<AuthPage mode="reset" />} />
              <Route path="/confirm-email-change" element={<TokenPage type="email" />} />
              <Route path="/offline/carreira" element={<OfflineCareerPage />} />
              <Route
                path="/painel"
                element={
                  <Protected>
                    <DashboardPage />
                  </Protected>
                }
              />
              <Route
                path="/transfers"
                element={
                  <Protected>
                    <TransfersPage />
                  </Protected>
                }
              />
              <Route
                path="/categorias-base/academy"
                element={
                  <Protected>
                    <AcademySeriesPage />
                  </Protected>
                }
              />
              <Route
                path="/academy"
                element={
                  <Protected>
                    <AcademySeriesPage />
                  </Protected>
                }
              />
              {/* PAGES-ERR-BOUNDARY-01 (GRUPO A, 29/11/2026): boundary de render nas
                  telas de pilotos — exceção (ex.: piloto gen_* sem ficha canônica)
                  mostra mensagem com retry em vez de tela preta. */}
              <Route
                path="/pilotos"
                element={
                  <Protected>
                    <PageErrorBoundary label="Catálogo de Pilotos">
                      <DriversPage />
                    </PageErrorBoundary>
                  </Protected>
                }
              />
              <Route
                path="/admin/*"
                element={
                  <ProtectedRoute requireAdmin>
                    <AdminPage />
                  </ProtectedRoute>
                }
              />
              {/* Alias defensivo para compatibilidade com links legados /adm */}
              <Route path="/adm" element={<Navigate to="/admin" replace />} />
              <Route path="/adm/*" element={<Navigate to="/admin" replace />} />
              <Route path="/planos" element={<PublicCommercialPage />} />
              <Route
                path="/minha-conta/plano"
                element={
                  <ProtectedRoute>
                    <MyPlanPage />
                  </ProtectedRoute>
                }
              />{' '}
              <Route
                path="/carreiras"
                element={
                  <Protected>
                    <CareersPage />
                  </Protected>
                }
              />
              {/* ENTREGA-05: /carreira/nova passa a ser a SELEÇÃO DE MODALIDADE.
                  O wizard legado saiu deste caminho e vive em /carreira/legada,
                  fora de qualquer menu — carreiras criadas por ele seguem válidas. */}
              <Route
                path="/carreira/nova"
                element={
                  <Protected>
                    <CareerModeSelectPage />
                  </Protected>
                }
              />
              <Route
                path="/carreira/legada"
                element={
                  <Protected>
                    <CreateCareerWizard />
                  </Protected>
                }
              />
              {/* ENTREGA-02: as duas modalidades aprovadas. */}
              <Route
                path="/carreira/rapida"
                element={
                  <Protected>
                    <RapidCareerWizard />
                  </Protected>
                }
              />
              <Route
                path="/carreira/personalizada"
                element={
                  <Protected>
                    <CustomCareerWizard />
                  </Protected>
                }
              />
              {/* ENTREGA-03: briefing obrigatório entre a criação e a Central. */}
              <Route
                path="/carreira/:careerId/briefing"
                element={
                  <Protected>
                    <CareerBriefingPage />
                  </Protected>
                }
              />
              {/* ENTREGA-04: área da APEX Challenger.
                  Sem id, resolve a carreira ativa — é o caminho do menu. */}
              <Route
                path="/carreira/:careerId/challenger"
                element={
                  <Protected>
                    <ChallengerPage />
                  </Protected>
                }
              />
              <Route
                path="/challenger"
                element={
                  <Protected>
                    <ChallengerPage />
                  </Protected>
                }
              />
              <Route
                path="/equipe"
                element={
                  <Protected>
                    <TeamHubPage />
                  </Protected>
                }
              />
              {/* APEX_21 / R01 — Central de Carreira. A carreira ativa é resolvida
                  pelo mecanismo canônico (careerService), nunca por parâmetro de
                  URL: /central-carreira não aceita id de terceiros. */}
              <Route
                path="/central-carreira"
                element={
                  <Protected>
                    <PageErrorBoundary label="Central de Carreira">
                      <CareerCentralPage />
                    </PageErrorBoundary>
                  </Protected>
                }
              />
              <Route
                path="/equipe/pilotos"
                element={
                  <Protected>
                    <PageErrorBoundary label="Pilotos & Mercado de Transferências">
                      <TeamDriversPage />
                    </PageErrorBoundary>
                  </Protected>
                }
              />
              <Route
                path="/equipe/carro"
                element={
                  <Protected>
                    <TeamCarPage />
                  </Protected>
                }
              />
              {/* GARAGEM-3D-201: ver os carros 3D com a pintura real de cada equipe. */}
              <Route
                path="/garagem"
                element={
                  <Protected>
                    <PageErrorBoundary label="Garagem 3D">
                      <Garagem3dPage />
                    </PageErrorBoundary>
                  </Protected>
                }
              />
              {/* CORRIDA-3D-LAB: pagina PARALELA para desenvolver o 3D sem tocar
                  na tela de corrida que os jogadores usam. Simula em memoria,
                  nao le carreira e nao grava nada. Nao entra em menu. */}
              <Route
                path="/corrida-3d"
                element={
                  <Protected>
                    <PageErrorBoundary label="Laboratorio da corrida 3D">
                      <Corrida3DLabPage />
                    </PageErrorBoundary>
                  </Protected>
                }
              />
              <Route
                path="/equipe/pneus"
                element={
                  <Protected>
                    <PageErrorBoundary label="Engenharia de Pneus">
                      <TyreEngineeringPage />
                    </PageErrorBoundary>
                  </Protected>
                }
              />
              <Route
                path="/equipe/projetos"
                element={
                  <Protected>
                    <TeamProjectsPageWrapper />
                  </Protected>
                }
              />
              <Route
                path="/equipe/instalacoes"
                element={
                  <Protected>
                    <TeamFacilitiesPage />
                  </Protected>
                }
              />
              <Route
                path="/equipe/financas"
                element={
                  <Protected>
                    <TeamFinancesPage />
                  </Protected>
                }
              />
              <Route
                path="/temporada"
                element={
                  <Protected>
                    <SeasonPage />
                  </Protected>
                }
              />
              <Route
                path="/noticias"
                element={
                  <Protected>
                    <PaddockNewsPage />
                  </Protected>
                }
              />
              <Route
                path="/temporada/resultado/:eventId"
                element={
                  <Protected>
                    <OfficialResultPage />
                  </Protected>
                }
              />
              <Route
                path="/temporada/fim-de-semana/:eventId"
                element={
                  <Protected>
                    <WeekendHubPage />
                  </Protected>
                }
              />
              {/* RACE-LIVE-ERR-01: boundary de render — exceção no painel live mostra
                  mensagem legível e nunca derruba a árvore (tela preta). */}
              <Route
                path="/temporada/corrida-live/:eventId"
                element={
                  <Protected>
                    <RaceLiveErrorBoundary>
                      <StandaloneRaceLivePage />
                    </RaceLiveErrorBoundary>
                  </Protected>
                }
              />
              {/* Alias defensivo para compatibilidade com links legados */}
              <Route
                path="/corrida-live/:eventId"
                element={
                  <Protected>
                    <RaceLiveErrorBoundary>
                      <StandaloneRaceLivePage />
                    </RaceLiveErrorBoundary>
                  </Protected>
                }
              />
              <Route
                path="/circuitos"
                element={
                  <Protected>
                    <CircuitsPage />
                  </Protected>
                }
              />
              <Route
                path="/equipes"
                element={
                  <Protected>
                    <TeamsPage />
                  </Protected>
                }
              />
              <Route
                path="/transfers"
                element={
                  <Protected>
                    <TransfersPage />
                  </Protected>
                }
              />
              <Route
                path="/transferencias"
                element={
                  <Protected>
                    <TransfersPage />
                  </Protected>
                }
              />
              <Route
                path="/categorias-base"
                element={
                  <Protected>
                    <FeederOverviewPage />
                  </Protected>
                }
              />
              <Route
                path="/categorias-base/f2"
                element={
                  <Protected>
                    <FeederCategoryPage tier="F2" />
                  </Protected>
                }
              />
              <Route
                path="/categorias-base/f3"
                element={
                  <Protected>
                    <FeederCategoryPage tier="F3" />
                  </Protected>
                }
              />
              <Route
                path="/academy"
                element={
                  <Protected>
                    <AcademySeriesPage />
                  </Protected>
                }
              />
              {/* PAGES-ERR-BOUNDARY-01: mesma proteção da rota /pilotos acima
                  (esta é a segunda declaração, posterior na árvore). */}
              <Route
                path="/pilotos"
                element={
                  <Protected>
                    <PageErrorBoundary label="Catálogo de Pilotos">
                      <DriversPage />
                    </PageErrorBoundary>
                  </Protected>
                }
              />
              <Route
                path="/motores"
                element={
                  <Protected>
                    <EnginesPage />
                  </Protected>
                }
              />
              <Route
                path="/estruturas"
                element={
                  <Protected>
                    <StructuresPage />
                  </Protected>
                }
              />
              <Route
                path="/academia"
                element={
                  <Protected>
                    <DriverAcademyPage />
                  </Protected>
                }
              />
              <Route
                path="/equipe/academia"
                element={
                  <Protected>
                    <DriverAcademyPage />
                  </Protected>
                }
              />
              {/* UX-UNI-01A — Universo APEX / Grid da Temporada: mesmo padrão da
                 rota /pilotos (Protected + PageErrorBoundary), dentro do Layout. */}
              <Route
                path="/universo-apex"
                element={
                  <Protected>
                    <PageErrorBoundary label="Universo APEX">
                      <UniverseApexPage />
                    </PageErrorBoundary>
                  </Protected>
                }
              />
            </Route>
            {/* APEX-ROSTER-2028-01 — TESTE A: rota de QA (execução real da suíte
                ADG-01..17 no navegador, fixtures 100% em memória — sem auth,
                sem ler dados da carreira real). */}
            <Route path="/qa/teste-a" element={<QaTesteAPage />} />
            {/* APEX-ROSTER-2028-01 — ETAPA 4A: preview READ-ONLY da regularização
                de elencos 2028 (auditoria sem escrita, sem decisões automáticas
                sobre a Audi; sem tocar a carreira real dz6x70tw5ce3vbr). */}
            <Route path="/roster-2028" element={<Roster2028PreviewPage />} />
            <Route path="/radar-temporada" element={<SeasonRadarPage />} />
            {/* APEX-ROSTER-2028-01 — ETAPA 4B: QA da regularização contratual 2028
                (suíte RRG2B-01..07 em memória + provas contra o hook real; sem auth). */}
            <Route path="/qa/roster-4b" element={<QaRoster4bPage />} />
            {/* APEX-REDESIGN-00 — Galeria demonstrativa do Design System (painel
                Ferrari, dados 100% fictícios). Guard administrativo: mesmo
                mecanismo de /admin/* (ProtectedRoute requireAdmin); as demais
                rotas QA (/qa/teste-a, /qa/roster-4b) permanecem sem alteração. */}
            <Route
              path="/qa/design-system"
              element={
                <ProtectedRoute requireAdmin>
                  <DsGalleryPage />
                </ProtectedRoute>
              }
            />
            <Route path="/inicio" element={<Navigate to="/" replace />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </AuthProvider>
      </TooltipProvider>
    </BrowserRouter>
  )
}
