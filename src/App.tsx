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
import ChallengerHubPage from '@/pages/ChallengerHubPage'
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
                path="/equipe/corrida-lab"
                element={
                  <Protected>
                    <Corrida3DLabPage />
                  </Protected>
                }
              />{' '}
              {/* CHALLENGER-MERGE-01 (28/12/2026) — A ANTIGA "F1 ACADEMY" NÃO MORA
                  MAIS AQUI. O dono: "pode remover a f1 academy da categoria de base
                  e renomeá-la para challenger e deixar na página challenger".
                  A rota continua existindo só como REDIRECIONAMENTO para quem tinha
                  o link salvo nos favoritos — nada de tela órfã nem 404. */}
              <Route
                path="/categorias-base/academy"
                element={<Navigate to="/challenger" replace />}
              />
              {/* CHALLENGER-MERGE-01: a rota curta /academy também leva à Challenger. */}
              <Route path="/academy" element={<Navigate to="/challenger" replace />} />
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
              {/* ENTREGA-04: área da APEX Challenger.
                  Sem id, resolve a carreira ativa — é o caminho do menu.
                  CHALLENGER-MERGE-01: as rotas passam pelo HUB, que mostra a
                  categoria paralela (antiga F1 Academy) e o campeonato
                  independente na mesma página. */}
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
              <Route
                path="/equipe/estruturas"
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
              {/* NOTICIAS-404-01 (29/12/2026) — A PÁGINA NOTÍCIAS DAVA "PAGE NOT
                  FOUND".

                  MEDIDO na produção v0.0.952: o menu (Layout.tsx, `baseNavItems`)
                  aponta para `/noticias` e a tela que responde por notícias é o
                  PaddockNewsPage — que só estava registrado em `/paddock`. Todo
                  clique em "Notícias" caía no NotFound. A rota canônica passa a
                  existir, e `/paddock` fica como alias para quem tinha o link.

                  Na mesma varredura, SETE outros destinos do menu também não
                  tinham rota (abaixo). Não é enfeite: cada um era um 404 real. */}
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
              {/* CATALOGOS-404-01 — destinos do menu sem rota. Os quatro catálogos
                  do Universo APEX e duas telas 3D eram alcançáveis apenas digitando
                  a URL, porque o componente existia mas a rota nunca foi registrada. */}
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
              {/* ATALHOS-3D-01: o Layout manda para `/corrida-3d` e `/garagem`,
                  mas as rotas registradas eram `/equipe/corrida-lab` e
                  `/equipe/garagem` — os dois atalhos do menu davam 404. */}
              <Route
                path="/corrida-3d"
                element={
                  <Protected>
                    <Corrida3DLabPage />
                  </Protected>
                }
              />
              {/* CORRIDA-2D-02 (29/12/2026) — a corrida vista de cima: carros do
                  acervo APEX (vista_superior) num sprite único, posicionados pelo
                  replay do motor oficial. A 3D continua existindo ao lado. */}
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
              {/* Menu do usuário (Layout.tsx): Meu Plano, Planos Comerciais e Nova
                  Carreira apontavam para rotas que não existiam. */}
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
              {/* PODIO-404-01 (29/12/2026) — O PÓDIO NUNCA APARECIA.

                  PEDIDO DO DONO: "quando finalizo a corrida principal, após
                  oficializar o resultado não está aparecendo a página do pódio".

                  MEDIDO: a tela do pódio ESTÁ pronta (OfficialResultPage, com o
                  bloco de 1º/2º/3º lugar). O que faltava era o CAMINHO. A
                  oficialização do GP faz `navigate('/temporada/resultado/<id>')`
                  (RaceLivePage.tsx, handleOfficializeFromLive) e o WeekendHub faz
                  o mesmo ao reabrir um evento COMPLETED — mas no bundle publicado
                  NENHUMA rota `/temporada/resultado/:eventId` estava registrada.
                  O jogador era jogado no NotFound logo depois de oficializar.

                  As duas rotas abaixo são as que o app já navega e não existiam.
                  `/temporada/fim-de-semana/:eventId` estava na mesma situação: o
                  hub do fim de semana abria 404. */}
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
              {/* Alias curto para o pódio, usado pelo botão "Ver Resultado Oficial". */}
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
              {/* WEEKEND-404-FIX — Rotas restauradas: todo o app (Central da
                  Carreira/blockedRoute do relógio, SeasonPage, WeekendHubPage,
                  RaceLivePage, GrandPrixModal) navega para `/temporada/...`,
                  que tinha sido perdida nos refactors de rotas — qualquer
                  clique em "Resolver agora" / "Continuar fim de semana" caía
                  no 404. Alias canônicos dos mesmos componentes. */}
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
