import { useEffect, useState, useCallback } from 'react'
import { toast } from 'sonner'

export interface PwaStatus {
  isInstallable: boolean
  isInstalled: boolean
  isIOS: boolean
  isOnline: boolean
  needRefresh: boolean
  promptInstall: () => Promise<boolean>
  updateServiceWorker: () => void
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

export function usePwa(): PwaStatus {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [isInstallable, setIsInstallable] = useState(false)
  const [isInstalled, setIsInstalled] = useState(false)
  const [isIOS, setIsIOS] = useState(false)
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' && 'onLine' in navigator ? navigator.onLine : true,
  )
  const [needRefresh, setNeedRefresh] = useState(false)
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null)

  // 1. Detectar iOS e status standalone
  useEffect(() => {
    if (typeof window === 'undefined') return

    const userAgent = window.navigator.userAgent.toLowerCase()
    const iosDevice = /iphone|ipad|ipod/.test(userAgent)
    setIsIOS(iosDevice)

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      // @ts-expect-error - navigator.standalone exists on iOS Safari
      window.navigator.standalone === true ||
      document.referrer.includes('android-app://')

    if (isStandalone) {
      setIsInstalled(true)
    }

    // Monitorar display mode se mudar em tempo real
    const displayModeQuery = window.matchMedia('(display-mode: standalone)')
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      setIsInstalled(e.matches)
    }
    displayModeQuery.addEventListener('change', handleDisplayModeChange)

    return () => {
      displayModeQuery.removeEventListener('change', handleDisplayModeChange)
    }
  }, [])

  // 2. Capturar beforeinstallprompt (Android / Chrome / Edge)
  useEffect(() => {
    if (typeof window === 'undefined') return

    const handleBeforeInstall = (e: Event) => {
      // Prevenir o banner automático intrusivo do navegador
      e.preventDefault()
      const promptEvent = e as BeforeInstallPromptEvent
      setDeferredPrompt(promptEvent)
      setIsInstallable(true)
    }

    const handleAppInstalled = () => {
      setIsInstalled(true)
      setIsInstallable(false)
      setDeferredPrompt(null)
      toast.success('APEX GP Manager 2.0 instalado com sucesso!')
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstall)
    window.addEventListener('appinstalled', handleAppInstalled)

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [])

  // 3. Monitorar status online/offline
  useEffect(() => {
    if (typeof window === 'undefined') return

    const handleOnline = () => {
      setIsOnline(true)
      toast.success('Conexão restabelecida. Carreira sincronizada.')
    }

    const handleOffline = () => {
      setIsOnline(false)
      toast.warning('Sem conexão — os dados da carreira precisam de internet.', {
        duration: 6000,
      })
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  // 4. Registrar Service Worker e monitorar atualizações
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return

    // Registrar o service worker
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        setRegistration(reg)

        // Verificar atualizações periodicamente
        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing
          if (!newWorker) return

          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              // Nova versão disponível pronta para assumir
              setNeedRefresh(true)
            }
          })
        })
      })
      .catch((err) => {
        console.warn('[PWA] Falha ao registrar Service Worker:', err)
      })

    // Se o controller mudar: não recarregar automaticamente abas ativas em uso.
    // O usuário é avisado via needRefresh e pode acionar updateServiceWorker / recarga explicitamente.
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // Intencionalmente sem window.location.reload() automático
    })
  }, [])

  // Função para disparar a instalação nativa (Android)
  const promptInstall = useCallback(async (): Promise<boolean> => {
    if (!deferredPrompt) {
      return false
    }

    try {
      await deferredPrompt.prompt()
      const choice = await deferredPrompt.userChoice
      if (choice.outcome === 'accepted') {
        setIsInstalled(true)
        setIsInstallable(false)
        setDeferredPrompt(null)
        return true
      }
      return false
    } catch (err) {
      console.warn('[PWA] Erro ao disparar prompt de instalação:', err)
      return false
    }
  }, [deferredPrompt])

  // Função para atualizar o service worker quando houver nova versão
  const updateServiceWorker = useCallback(() => {
    if (registration && registration.waiting) {
      registration.waiting.postMessage({ type: 'SKIP_WAITING' })
    } else {
      window.location.reload()
    }
  }, [registration])

  return {
    isInstallable,
    isInstalled,
    isIOS,
    isOnline,
    needRefresh,
    promptInstall,
    updateServiceWorker,
  }
}
