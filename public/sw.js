/**
 * APEX GP Manager 2.0 — Service Worker Seguro
 *
 * Estratégia:
 * 1. Cache First (com revalidação) para recursos estáticos da casca (HTML, CSS, JS, SVG, fontes, ícones).
 * 2. Network-First / BYPASS absoluto para PocketBase API (/api/*) — NUNCA cachear dados de carreira!
 * 3. Fallback gracioso para offline.html se a navegação falhar e o usuário estiver desconectado.
 */

const CACHE_VERSION = 'apex-pwa-v1.0.1'
const SHELL_CACHE_NAME = `apex-shell-${CACHE_VERSION}`

// Recurso obrigatório de contingência offline
const REQUIRED_PRECACHE_ASSET = '/offline.html'

// Recursos opcionais da casca
const OPTIONAL_PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/manifest.json',
  '/pwa-icon.svg',
  '/pwa-maskable.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/favicon.ico',
]

/**
 * Localiza o cache final de build preparado pelo appPackageService (apex-app-build-*)
 */
async function getPreparedAppBuildCache() {
  const cacheKeys = await caches.keys()
  const appBuildCaches = cacheKeys.filter((k) => k.startsWith('apex-app-build-'))
  if (appBuildCaches.length === 0) return null

  // Usar o mais recente pelo nome do cache
  const latestCacheName = appBuildCaches[appBuildCaches.length - 1]
  const cache = await caches.open(latestCacheName)

  // Conferir se o pacote está completo (possui index.html e offline.html)
  const hasIndex = await cache.match('/index.html')
  const hasOffline = await cache.match('/offline.html')
  if (!hasIndex || !hasOffline) {
    return null
  }
  return { cache, cacheName: latestCacheName }
}

// Instalação do Service Worker
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE_NAME).then(async (cache) => {
      // 1. Armazenar recurso obrigatório (/offline.html) com verificação de integridade
      // Garante que o arquivo é a página de contingência real, não fallback /index.html do servidor
      const response = await fetch(REQUIRED_PRECACHE_ASSET, { cache: 'no-cache' })
      if (!response.ok) {
        throw new Error(
          `[APEX SW] Falha ao obter ${REQUIRED_PRECACHE_ASSET}: status ${response.status}`,
        )
      }
      const text = await response.clone().text()
      if (!text.includes('APEX — Sem conexão') && !text.includes('MODO OFFLINE')) {
        throw new Error(
          '[APEX SW] Conteúdo de contingência inválido (possível fallback para index.html do servidor)',
        )
      }
      await cache.put(REQUIRED_PRECACHE_ASSET, response)

      // 2. Precache opcional em tratamento separado: falha opcional não cancela a instalação
      try {
        await cache.addAll(OPTIONAL_PRECACHE_ASSETS)
      } catch (err) {
        console.warn('[APEX SW] Aviso no precache opcional:', err)
      }
    }),
  )
  // Nota: remoção do skipWaiting incondicional para evitar atualização abrupta em abas ativas
})

// Ativação do Service Worker
self.addEventListener('activate', (event) => {
  event.waitUntil(
    // Eliminação da limpeza destrutiva: preserva caches de versões anteriores e de outros módulos.
    // A retenção/limpeza versionada será tratada na etapa de pacotes de recursos.
    self.clients.claim(),
  )
})

// Interceptação de requisições
self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)

  // 1. REGRA CRÍTICA: NUNCA interceptar ou cachear a API do PocketBase ou chamadas com métodos não-GET
  if (
    request.method !== 'GET' ||
    url.pathname.startsWith('/api/') ||
    url.hostname.includes('pocketbase') ||
    (url.hostname.includes('goskip.dev') && url.pathname.includes('/api'))
  ) {
    // Network puro sem tocar no cache
    return
  }

  // 2. Navegação de páginas HTML (SPA)
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(request)
          // Uma resposta HTTP 4xx/5xx não é falha de conexão: não substituir pela contingência
          if (networkResponse && networkResponse.status === 200) {
            const responseClone = networkResponse.clone()
            try {
              const cache = await caches.open(SHELL_CACHE_NAME)
              await cache.put(request, responseClone)
            } catch (cacheErr) {
              // Falha ao gravar no cache não deve transformar resposta válida em sem conexão
              console.warn('[APEX SW] Falha ao atualizar cache de navegação:', cacheErr)
            }
          }
          return networkResponse
        } catch (_networkError) {
          // Falha real de rede
          const reqUrl = new URL(request.url)

          // EXCEÇÃO ESTRITAMENTE DELIMITADA: /offline/carreira
          // Se a rota for a rota delimitada de consulta local, verificar o pacote preparado
          if (
            reqUrl.pathname === '/offline/carreira' ||
            reqUrl.pathname.startsWith('/offline/carreira')
          ) {
            try {
              const prepared = await getPreparedAppBuildCache()
              if (prepared) {
                // Servir o index.html rigorosamente do MESMO pacote de build preparado
                const packageHtml = await prepared.cache.match('/index.html')
                if (packageHtml) {
                  return packageHtml
                }
              }
            } catch (pkgErr) {
              console.warn('[APEX SW] Erro ao servir rota offline do pacote:', pkgErr)
            }
            // Se o pacote não estiver preparado ou for incompatível, mantém a contingência
          }

          // Para todas as demais rotas offline (ou se o pacote estiver incompleto):
          // consultar diretamente /offline.html dentro de SHELL_CACHE_NAME
          try {
            const cache = await caches.open(SHELL_CACHE_NAME)
            const offlineResponse = await cache.match(REQUIRED_PRECACHE_ASSET)
            if (offlineResponse) {
              return offlineResponse
            }
          } catch (cacheErr) {
            console.warn('[APEX SW] Erro ao buscar contingência no cache:', cacheErr)
          }

          // Se a página de contingência também estiver indisponível no cache atual, retornar 503 explícito
          return new Response('Sem conexão — os dados da carreira precisam de internet.', {
            status: 503,
            statusText: 'Service Unavailable',
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          })
        }
      })(),
    )
    return
  }

  // 3. Recursos estáticos locais (CSS, JS, imagens, fontes)
  if (
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/assets/') ||
      url.pathname.endsWith('.js') ||
      url.pathname.endsWith('.css') ||
      url.pathname.endsWith('.png') ||
      url.pathname.endsWith('.jpg') ||
      url.pathname.endsWith('.jpeg') ||
      url.pathname.endsWith('.svg') ||
      url.pathname.endsWith('.woff2') ||
      url.pathname.endsWith('.woff'))
  ) {
    event.respondWith(
      (async () => {
        // Se estiver offline ou online, tentar encontrar o asset no pacote preparado primeiro
        // para garantir compatibilidade exata com o bundle do build
        try {
          const prepared = await getPreparedAppBuildCache()
          if (prepared) {
            const matchInPrepared = await prepared.cache.match(request)
            if (matchInPrepared) {
              return matchInPrepared
            }
          }
        } catch (_err) {
          // Fallback para os outros caches
        }

        // Tentar os demais caches (incluindo SHELL_CACHE_NAME)
        const cachedResponse = await caches.match(request)
        if (cachedResponse) {
          // Revalidação em background se online
          fetch(request)
            .then((networkResponse) => {
              if (networkResponse && networkResponse.status === 200) {
                caches.open(SHELL_CACHE_NAME).then((cache) => {
                  cache.put(request, networkResponse)
                })
              }
            })
            .catch(() => {})
          return cachedResponse
        }

        try {
          const networkResponse = await fetch(request)
          if (networkResponse && networkResponse.status === 200) {
            const responseClone = networkResponse.clone()
            try {
              const cache = await caches.open(SHELL_CACHE_NAME)
              await cache.put(request, responseClone)
            } catch {
              // Ignora erro de escrita no cache
            }
          }
          return networkResponse
        } catch (fetchErr) {
          // NUNCA devolver HTML como resposta a scripts ou estilos (rejeição estrita de SPA fallback)
          return new Response('Asset indisponível offline.', {
            status: 404,
            statusText: 'Not Found',
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          })
        }
      })(),
    )
    return
  }

  // 4. Recursos externos (como Google Fonts ou CDNs permitidas) — Network first com fallback de cache
  if (
    url.hostname.includes('fonts.googleapis.com') ||
    url.hostname.includes('fonts.gstatic.com') ||
    url.hostname.includes('raw.githubusercontent.com')
  ) {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const responseClone = networkResponse.clone()
            caches.open(SHELL_CACHE_NAME).then((cache) => {
              cache.put(request, responseClone)
            })
          }
          return networkResponse
        })
        .catch(() => caches.match(request)),
    )
  }
})

// Mensagens entre cliente e Service Worker
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})
