/* Main entry point for the application - renders the root React component */
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './main.css'
import { installAlwaysVisibleScrollbar } from './lib/alwaysVisibleScrollbar'

// SCROLLBAR-ALWAYS-01: barra de rolagem sempre visível — instala o indicador
// mobile (desktop usa as regras nativas de main.css). Só age onde há
// transbordo real, inclusive em conteúdos montados depois (diálogos).
if (typeof window !== 'undefined') {
  installAlwaysVisibleScrollbar()
}

// @skip-protected: Do not remove. Required for React rendering.
createRoot(document.getElementById('root')!).render(<App />)
