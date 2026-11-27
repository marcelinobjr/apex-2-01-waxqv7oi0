import { Loader2 } from 'lucide-react'

/**
 * Overlay de "salvando" usado nas sessões do fim de semana.
 *
 * MOBILE-RACELIVE-01: no celular o overlay cobria controles essenciais da parte
 * inferior da tela (botões de concluir sessão, informações do grid). Agora:
 *  - mobile: banner fino fixo no TOPO da tela (embaixo do header), sem fundo
 *    escurecido, apontando o save sem bloquear interação;
 *  - desktop (sm+): exatamente o overlay central anterior, com fundo escurecido.
 */
export function SessionSaveOverlay({
  isSaving,
  message = 'Salvando progresso...',
}: {
  isSaving: boolean
  message?: string
}) {
  if (!isSaving) return null

  return (
    <>
      {/* Mobile: banner fixo no topo, compacto, sem bloquear a tela */}
      <div className="sm:hidden fixed top-0 inset-x-0 z-[70] bg-slate-900/95 border-b border-amber-500/40 px-3 py-2 flex items-center gap-2 shadow-md">
        <Loader2 className="h-4 w-4 text-amber-400 animate-spin shrink-0" />
        <span className="text-xs font-medium text-amber-200 truncate">{message}</span>
      </div>

      {/* Desktop (sm+): overlay central original, com véu escurecido */}
      <div className="hidden sm:flex fixed inset-0 z-50 items-center justify-center bg-black/60 backdrop-blur-sm">
        <div className="bg-slate-900 border border-amber-500/40 rounded-xl px-6 py-5 flex flex-col items-center gap-3 shadow-2xl max-w-sm mx-4">
          <Loader2 className="h-8 w-8 text-amber-400 animate-spin" />
          <span className="text-sm font-medium text-amber-200 text-center">{message}</span>
        </div>
      </div>
    </>
  )
}
