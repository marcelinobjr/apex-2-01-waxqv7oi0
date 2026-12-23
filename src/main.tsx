/* Main entry point for the application - renders the root React component */
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './main.css'
/* APEX-REDESIGN-01.01-R03 — imports via JS (não via @import no fim do
 * main.css): o pipeline CSS do Vite/PostCSS descarta @import que não precede
 * todas as demais instruções, e o build sai 0 sem embutir nada — daí a Landing
 * (e os tokens --ds-*) nunca terem chegado ao bundle na v0.0.19/20. A ordem
 * main.css → tokens.css → landing.css é garantida pela ordem de imports ESM. */
import './design-system/tokens.css'
import './design-system/landing.css'
/* APEX-REDESIGN-01.02 — estilos da tela de Login (por último: sobrepõe a
 * landing apenas dentro de .login-page, escopo exclusivo dessa página). */
import './design-system/login.css'
/* APEX-REDESIGN-01.03 — estilos da tela de Cadastro (por último: sobrepõe a
 * landing/login apenas dentro de .signup-page, escopo exclusivo dessa página). */
import './design-system/signup.css'
/* APEX-REDESIGN-01.07 — estilos do Dashboard do Usuário (/painel), escopados
 * em .dashboard-page (não afeta Landing, Login, Cadastro nem o app legado). */
import './design-system/dashboard.css'
/* APEX-REDESIGN-01.08 — estilos de Minhas Carreiras (/carreiras), escopados em
 * .careers-page; importado APÓS o dashboard para sobrepor apenas nessa tela. */
import './design-system/careers.css'
/* APEX201-REDESIGN-CALENDARIO — estilos da etapa 5 (Calendário) do
 * CustomCareerWizard, escopados em .apx5cal/.apx-ds-overlay; importado por
 * último para só valer dentro desse escopo. */
import './design-system/career-wizard-calendar.css'
/* APEX201-REDESIGN-REVISAO — estilos da etapa 8 (Revisão / Central de
 * Confirmação) do CustomCareerWizard, escopados em .apx8rv-*; importado por
 * último para só valer dentro desse escopo. */
import './design-system/career-wizard-review.css'
/* APEX201-UX-02 — Central da Equipe (/equipe) + fichas 02.02/02.03, escopados
 * em .apx2ce- (página), .apx2ds- e .apx-dossier__ (fichas). Importado por
 * último para valer apenas dentro desses escopos. */
import './design-system/team-hub.css'
/* PILOTOS-03.01: classes .apx2pc-* da página Pilotos e Contratos (importado
 * APÓS o team-hub para sobrepor apenas nessa tela). */
import './design-system/team-drivers.css'
/* APEX201-FICHA-PILOTO-01: ficha compartilhada do piloto (.apxfp-*, escopo
 * exclusivo do modal — não afeta páginas). */
import './design-system/driver-profile.css'
/* APEX201-UX-04A — Carro & Engenharia (/equipe/carro), escopado em .apx2car-*;
 * importado por último para valer apenas dentro desse escopo. */
import './design-system/car-engineering.css'
import './design-system/car-engineering-shell.css'
/* APEX201-UX-04B — corpo das telas de Carro & Engenharia (Visão Geral, os 8
 * cartões do chassi, Estoque da equipe e Assoalho/Difusor). Importado DEPOIS
 * do shell: as 4 classes compartilhadas ficam definidas só no shell. */
import './design-system/car-engineering-body.css'
/* F1A-VIS-REC-03 — o car-engineering-body.css foi reescrito em 09/12 (commit
 * 8ac67950) e ~150 blocos .apx2car-* que o TSX usa ficaram sem definicao: a aba
 * Carro & Engenharia perdeu grade, cartoes e tipografia. Estes tres arquivos
 * trazem de volta os blocos, extraidos dos commits em que ainda resolviam,
 * mais as 11 classes do box de substituicao que nunca tiveram CSS. Apendice
 * puro: nenhum seletor existente e reescrito. */
import './design-system/car-engineering-recovery-1.css'
import './design-system/car-engineering-recovery-2.css'
import './design-system/car-engineering-recovery-3.css'
/* F1A-VIS-REC-04 — media queries e regras compostas que a primeira extracao
 * deixou de fora (.apx2car-pu-maingrid 57fr/43fr, .apx2car-pu-installed-card
 * 45fr/55fr, banco de PUs em 2/3 colunas, virar cartoes no estoque). */
import './design-system/car-engineering-recovery-4.css'
/* F1A-VIS-05 — ficha tecnica/substituicao em largura util e com rolagem
 * (max-w-lg do shadcn espremia a coluna do banco) + barras de integridade
 * preenchidas (faltava a regra .apx2car-bar-fill no bundle). */
import './design-system/car-engineering-fix-05.css'
/* F1A-VIS-06 — Estoque da Equipe na referência visual do dono (09/12/2026):
 * cabeçalho, 4 indicadores com ícone e tabela COMPONENTE · CARRO #1 · CARRO #2 ·
 * RESERVAS · VERSÕES NO ESTOQUE · CUSTO DE FABRICAÇÃO · AÇÃO. */
import './design-system/team-stock-05.css'
/* RD-UI (10/12/2026) — módulo P&D: namespace .apx2rdns-*, ESCOPO EXCLUSIVO do
 * módulo (Projetos, Versões, Fabricação, Próxima Temporada). Nenhum seletor
 * toca outra página e nenhum token --ds-* é redefinido. Importado por último
 * para não interferir no que já existe. */
import './design-system/rd-module.css'
/* UX-08A — Temporada/Calendário: classes .stc-* (cabeçalho, abas, GP em
 * destaque, trilha, janela de 6 etapas, chips de sessão, painéis regulamentares
 * compactos e painel de detalhes do circuito). Importado por último. */
import './components/season/season-calendar.css'
/* UX-UNI-01A — Universo APEX / Grid da Temporada: namespace .unv-*, escopo
 * exclusivo da página /universo-apex. Importado por último para não
 * interferir no que já existe. */
import './design-system/universo-apex.css'
/* UX-UNI-01B.1 — Universo APEX / Catálogo de Equipes (/equipes): namespace
 * .unvc-*, escopo exclusivo da página. Importado por último. */
import './design-system/universo-apex-catalog.css'
import { installAlwaysVisibleScrollbar } from './lib/alwaysVisibleScrollbar'

// SCROLLBAR-ALWAYS-01: barra de rolagem sempre visível — instala o indicador
// mobile (desktop usa as regras nativas de main.css). Só age onde há
// transbordo real, inclusive em conteúdos montados depois (diálogos).
if (typeof window !== 'undefined') {
  installAlwaysVisibleScrollbar()
}

// @skip-protected: Do not remove. Required for React rendering.
createRoot(document.getElementById('root')!).render(<App />)
