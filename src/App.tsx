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
import DashboardPage from '@/pages/DashboardPage'
import { DriverAcademyPage } from '@/pages/DriverAcademyPage'
import CreateCareerWizard from '@/pages/CreateCareerPage'
import RapidCareerWizard from '@/pages/RapidCareerWizard'
import CustomCareerWizard from '@/pages/CustomCareerWizard'
import CareerBriefingPage from '@/pages/CareerBriefingPage'
import CareerModeSelectPage from '@/pages/CareerModeSelectPage'
import { CareersPage } from '@/pages/CareersPage'
import { TeamHubPage } from '@/pages/TeamHubPage'
import { TeamDriversPage } from '@/pages/TeamDriversPage'
import { TeamCarPage } from '@/pages/TeamCarPage'
import Garagem3dPage from '@/pages/Garagem3dPage'
import Corrida3DLabPage from '@/pages/Corrida3DLabPage'
// CORRIDA-2D-02 (29/12/2026) — a corrida vista de cima, com os carros do acervo.
import Corrida2DPage from '@/pages/Corrida2DPage'
// GARAGEM-2D-01 (29/12/2026) — a garagem onde se pinta o carro da equipe.
import Garagem2DPage from '@/pages/Garagem2DPage'
import TyreEngineeringPage from '@/pages/TyreEngineeringPage'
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
import ChallengerHubPage from '@/pages/ChallengerHubPage'
import FeederOverviewPage from '@/pages/FeederOverviewPage'
import FeederCategoryPage from '@/pages/FeederCategoryPage'
import { QaTesteAPage } from '@/pages/QaTesteAPage'
import { QaRoster4bPage } from '@/pages/QaRoster4bPage'
import DsGalleryPage from '@/pages/qa/DsDemoPanelPage'
import { Roster2028PreviewPage } from '@/pages/Roster2028PreviewPage'
import { SeasonRadarPage } from '@/pages/SeasonRadarPage'
/* UX-UNI-01A — Universo APEX / Grid da Temporada: leitura dos dados da
 * carreira ativa (grid, busca, paginação, ficha da equipe). */
import { UniverseApexPage } from '@/features/universo-apex/UniverseApexPage'
/* APEX_21 / R01-R02 — Central de Carreira: ponto de partida da carreira ativa. */
import CareerCentralPage from '@/pages/CareerCentralPage'

const Protected = ({ children }: { children: React.ReactNode }) => (
  <ProtectedRoute>{children}</ProtectedRoute>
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
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route path="/verify-email" element={<TokenPage type="verify" />} />
              <Route path="/forgot-password" element={<AuthPage mode="forgot" />} />
              <Route path="/reset-password" element={<AuthPage mode="reset" />} />
              <Route path="/confirm-email-change" element={<TokenPage type="email" />} />
              <Route path="/offline/carreira" element={<OfflineCareerPage />} />

              {/* CHALLENGER-MERGE-01 (28/12/2026) — A ANTIGA "F1 ACADEMY" NÃO MORA
                  MAIS AQUI. A rota continua existindo só como REDIRECIONAMENTO para
                  quem tinha o link salvo — nada de tela órfã nem 404. */}
              <Route
                path="/categorias-base/academy"
                element={<Navigate to="/challenger" replace />}
              />
              <Route path="/academy" element={<Navigate to="/challenger" replace />} />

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

              <Route
                path="/cadastro"
                element={
                  <Protected>
                    <CareerModeSelectPage />
                  </Protected>
                }
              />
              <Route
                path="/carreiras"
                element={
                  <Protected>
                    <CareersPage />
                  </Protected>
                }
              />
              <Route
                path="/career/custom"
                element={
                  <Protected>
                    <CustomCareerWizard />
                  </Protected>
                }
              />
              <Route
                path="/career/new"
                element={
                  <Protected>
                    <RapidCareerWizard />
                  </Protected>
                }
              />
              <Route
                path="/create-career"
                element={
                  <Protected>
                    <CreateCareerWizard />
                  </Protected>
                }
              />
              <Route
                path="/dashboard"
                element={
                  <Protected>
                    <DashboardPage />
                  </Protected>
                }
              />
              <Route
                path="/plano"
                element={
                  <Protected>
                    <MyPlanPage />
                  </Protected>
                }
              />
              <Route
                path="/comercial"
                element={
                  <Protected>
                    <PublicCommercialPage />
                  </Protected>
                }
              />
              <Route
                path="/carreira/:careerId/briefing"
                element={
                  <Protected>
                    <CareerBriefingPage />
                  </Protected>
                }
              />
              <Route
                path="/briefing"
                element={
                  <Protected>
                    <CareerBriefingPage />
                  </Protected>
                }
              />

              {/* ENTREGA-04 / CHALLENGER-MERGE-01 — área da APEX Challenger. */}
              <Route
                path="/carreira/:careerId/challenger"
                element={
                  <Protected>
                    <ChallengerHubPage />
                  </Protected>
                }
              />
              <Route
                path="/challenger"
                element={
                  <Protected>
                    <ChallengerHubPage />
                  </Protected>
                }
              />

              <Route
                path="/central-carreira"
                element={
                  <Protected>
                    <CareerCentralPage />
                  </Protected>
                }
              />
              <Route
                path="/carreira/:careerId"
                element={
                  <Protected>
                    <CareerCentralPage />
                  </Protected>
                }
              />

              {/* ---------------------------------------------------------- equipe */}
              <Route
                path="/equipe"
                element={
                  <Protected>
                    <TeamHubPage />
                  </Protected>
                }
              />
              <Route
                path="/equipe/pilotos"
                element={
                  <Protected>
                    <TeamDriversPage />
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
              <Route
                path="/garagem-2d"
                element={
                  <Protected>
                    <Garagem2DPage />
                  </Protected>
                }
              />
              <Route
                path="/equipe/corrida-lab"
                element={
                  <Protected>
                    <Corrida3DLabPage />
                  </Protected>
                }
              />
              <Route
                path="/equipe/pneus"
                element={
                  <Protected>
                    <TyreEngineeringPage />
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
              {/* ESTRUTURAS-404-01 (31/12/2026) — O ACESSO A ESTRUTURAS DAVA
                  "PAGE NOT FOUND".

                  MEDIDO no bundle publicado: QUATRO links do app navegam para
                  `/equipe/instalacoes` — o botão "Gerenciar instalação" do hub da
                  equipe, o "Gerenciar Obra na Central de Instalações" do cartão de
                  obra, o atalho "Instalações QG" da grade de gestão e um breadcrumb
                  da própria página de instalações. Essa rota NUNCA foi registrada:
                  a tela existia só em `/equipe/estruturas`. Todo clique caía no
                  NotFound, e o jogador via "página não encontrada".

                  Correção: as duas rotas apontam para a MESMA tela
                  (TeamFacilitiesPage). `/equipe/estruturas` continua sendo a
                  canônica do menu; `/equipe/instalacoes` é o apelido que os
                  botões internos já usavam. Nada é duplicado de tela — é o mesmo
                  componente em dois caminhos. */}
              <Route
                path="/equipe/estruturas"
                element={
                  <Protected>
                    <TeamFacilitiesPage />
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
                path="/equipe/academia"
                element={
                  <Protected>
                    <DriverAcademyPage />
                  </Protected>
                }
              />

              {/* ------------------------------------------------------- temporada */}
              <Route
                path="/temporada"
                element={
                  <Protected>
                    <SeasonPage />
                  </Protected>
                }
              />
              {/* PODIO-404-01 / WEEKEND-404-FIX — as duas rotas abaixo são as que o
                  app já navega ao oficializar um GP e ao reabrir o fim de semana. */}
              <Route
                path="/temporada/fim-de-semana/:eventId"
                element={
                  <Protected>
                    <WeekendHubPage />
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
                path="/temporada/corrida-live/:eventId"
                element={
                  <Protected>
                    <RaceLiveErrorBoundary>
                      <StandaloneRaceLivePage />
                    </RaceLiveErrorBoundary>
                  </Protected>
                }
              />
              <Route
                path="/resultado/:eventId"
                element={
                  <Protected>
                    <OfficialResultPage />
                  </Protected>
                }
              />
              <Route
                path="/resultado-oficial/:eventId"
                element={
                  <Protected>
                    <OfficialResultPage />
                  </Protected>
                }
              />
              <Route
                path="/fim-de-semana"
                element={
                  <Protected>
                    <WeekendHubPage />
                  </Protected>
                }
              />
              <Route
                path="/fim-de-semana/:eventId"
                element={
                  <Protected>
                    <WeekendHubPage />
                  </Protected>
                }
              />

              {/* ------------------------------------------------ catálogos e 3D */}
              <Route
                path="/noticias"
                element={
                  <Protected>
                    <PaddockNewsPage />
                  </Protected>
                }
              />
              <Route
                path="/paddock"
                element={
                  <Protected>
                    <PaddockNewsPage />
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
                path="/corrida-3d"
                element={
                  <Protected>
                    <Corrida3DLabPage />
                  </Protected>
                }
              />
              <Route
                path="/corrida-2d"
                element={
                  <Protected>
                    <Corrida2DPage />
                  </Protected>
                }
              />
              <Route
                path="/garagem"
                element={
                  <Protected>
                    <Garagem3dPage />
                  </Protected>
                }
              />

              {/* --------------------------------------------------- menu do usuário */}
              <Route
                path="/minha-conta/plano"
                element={
                  <Protected>
                    <MyPlanPage />
                  </Protected>
                }
              />
              <Route
                path="/planos"
                element={
                  <Protected>
                    <PublicCommercialPage />
                  </Protected>
                }
              />
              <Route
                path="/carreira/nova"
                element={
                  <Protected>
                    <CareerModeSelectPage />
                  </Protected>
                }
              />

              {/* ----------------------------------------------- categorias de base */}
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
                path="/perfil-piloto/:driverId"
                element={
                  <Protected>
                    <PageErrorBoundary label="Perfil de Piloto">
                      <DriversPage />
                    </PageErrorBoundary>
                  </Protected>
                }
              />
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
              <Route
                path="/transfers"
                element={
                  <Protected>
                    <TransfersPage />
                  </Protected>
                }
              />
            </Route>

            {/* ------------------------------------------------ rotas de QA (sem auth) */}
            <Route path="/qa/teste-a" element={<QaTesteAPage />} />
            <Route path="/roster-2028" element={<Roster2028PreviewPage />} />
            <Route path="/radar-temporada" element={<SeasonRadarPage />} />
            <Route path="/qa/roster-4b" element={<QaRoster4bPage />} />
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
