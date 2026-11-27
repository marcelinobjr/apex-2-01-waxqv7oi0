import { useState } from 'react'
import { Download, RefreshCw, Share, WifiOff, X } from 'lucide-react'
import { usePwa } from '@/hooks/use-pwa'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

export function PwaInstallPrompt() {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isOnline,
    needRefresh,
    promptInstall,
    updateServiceWorker,
  } = usePwa()

  const [iosModalOpen, setIosModalOpen] = useState(false)
  const [dismissed, setDismissed] = useState(false)

  // 1. Alerta de Atualização de Versão ("Nova versão disponível — recarregar")
  if (needRefresh) {
    return (
      <aside
        aria-label="Notificação de atualização"
        className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:w-96 z-50 p-4 rounded-xl border border-emerald-500/50 bg-[#141a23]/95 backdrop-blur-md shadow-2xl flex items-center justify-between gap-3 text-white"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center shrink-0 text-emerald-400">
            <RefreshCw className="w-5 h-5 animate-spin" />
          </div>
          <div>
            <div className="font-bold text-sm tracking-wide">Nova versão disponível</div>
            <div className="text-xs text-muted-foreground">
              Recarregue para receber as melhorias
            </div>
          </div>
        </div>
        <Button
          size="sm"
          onClick={updateServiceWorker}
          className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold shrink-0 text-xs px-3"
        >
          Recarregar
        </Button>
      </aside>
    )
  }

  // 2. Banner de Estado Offline (quando cair a internet)
  if (!isOnline) {
    return (
      <aside
        aria-label="Aviso de conexão offline"
        className="fixed top-16 sm:top-20 inset-x-0 z-40 bg-amber-950/90 border-b border-amber-600/50 backdrop-blur-md px-4 py-2 text-center text-amber-200 text-xs sm:text-sm font-medium flex items-center justify-center gap-2 shadow-lg"
      >
        <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
        <span>Sem conexão — os dados da carreira precisam de internet para sincronizar.</span>
      </aside>
    )
  }

  // Se já está instalado ou foi dispensado temporariamente nesta sessão, não mostra o botão de instalação
  if (isInstalled || dismissed) {
    return null
  }

  // Botão/convite discreto de "Instalar app"
  // Funciona no Android via BeforeInstallPrompt, ou no iOS abrindo modal com instruções curtas do Safari
  const showPromptButton = isInstallable || isIOS

  if (!showPromptButton) {
    return null
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      const accepted = await promptInstall()
      if (accepted) {
        setDismissed(true)
      }
    } else if (isIOS) {
      setIosModalOpen(true)
    }
  }

  return (
    <>
      {/* Botão flutuante ou barra discreta no canto inferior direito */}
      <aside
        aria-label="Instalação do aplicativo"
        className="fixed bottom-5 right-4 z-40 flex items-center gap-2 p-2 pl-3 rounded-full border border-emerald-500/40 bg-[#0a0d12]/90 backdrop-blur-md shadow-xl transition-all duration-300 hover:border-emerald-400"
      >
        <div className="flex items-center gap-2 cursor-pointer" onClick={handleInstallClick}>
          <div className="w-7 h-7 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
            <Download className="w-3.5 h-3.5" />
          </div>
          <span className="text-xs font-bold uppercase tracking-wider text-emerald-400 pr-1">
            Instalar App
          </span>
        </div>
        <button
          onClick={() => setDismissed(true)}
          className="text-muted-foreground hover:text-white p-1 rounded-full transition-colors"
          aria-label="Dispensar convite de instalação"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </aside>

      {/* Modal explicativo específico para iOS / Safari */}
      <Dialog open={iosModalOpen} onOpenChange={setIosModalOpen}>
        <DialogContent className="technical-panel max-w-sm border-emerald-500/40 bg-[#141a23]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-white">
              <Download className="w-5 h-5 text-emerald-400" />
              Instalar no iPhone / iPad
            </DialogTitle>
            <DialogDescription className="text-muted-foreground text-xs">
              Adicione o APEX GP Manager 2.0 à tela inicial para tela cheia e performance máxima.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-sm text-gray-200">
            <div className="flex items-start gap-3">
              <div className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-xs shrink-0">
                1
              </div>
              <p className="text-xs leading-relaxed">
                Toque no botão de <strong>Compartilhar</strong>{' '}
                <Share className="inline w-3.5 h-3.5 mx-1 text-emerald-400" /> na barra inferior do
                Safari.
              </p>
            </div>

            <div className="flex items-start gap-3">
              <div className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-xs shrink-0">
                2
              </div>
              <p className="text-xs leading-relaxed">
                Role para baixo e selecione <strong>&quot;Adicionar à Tela de Início&quot;</strong>.
              </p>
            </div>

            <div className="flex items-start gap-3">
              <div className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-xs shrink-0">
                3
              </div>
              <p className="text-xs leading-relaxed">
                Confirme em <strong>&quot;Adicionar&quot;</strong> no canto superior direito para
                abrir em tela cheia.
              </p>
            </div>
          </div>

          <Button
            onClick={() => setIosModalOpen(false)}
            className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs uppercase tracking-wider"
          >
            Entendido
          </Button>
        </DialogContent>
      </Dialog>
    </>
  )
}
