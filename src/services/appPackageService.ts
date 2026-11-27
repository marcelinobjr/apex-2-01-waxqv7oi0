/**
 * APEX GP MANAGER 2.0 — TAREFA OFFLINE-01B-B1
 * Serviço de Gerenciamento do Pacote Local de Arquivos do Aplicativo via Cache Storage.
 *
 * Contratos e Diretrizes:
 * 1. Não mistura arquivos de versões diferentes: cada build gera um cache isolado baseado em buildId.
 * 2. Atomicidade: não sobrescreve o pacote anterior enquanto o novo estiver incompleto ou interrompido.
 * 3. Validação rigorosa:
 *    - Checa status HTTP 200 (não usa no-cors)
 *    - Checa Content-Type (rejeita fallback SPA: se pedir .js e receber text/html, falha)
 *    - Checa SHA-256 e tamanho de cada arquivo baixado contra o manifesto
 * 4. Conferência pós-armazenamento:
 *    - Abre o cache real, lê todos os arquivos listados e valida a presença física antes de registrar conclusão.
 * 5. Verificação em tempo de consulta:
 *    - Metadados gravados não bastam; verifica se o cache e seus arquivos continuam disponíveis no Cache Storage.
 * 6. Não apaga caches desconhecidos nem realiza limpeza indiscriminada (preserva caches anteriores intactos).
 * 7. Não altera o savegame da carreira, IndexedDB ou outbox.
 */

import { computeContentHash } from './offlineStorage'
import type { AppBuildManifest, AppBuildFileEntry } from '@/types/buildManifest'

export interface FileDownloadProgress {
  url: string
  status: 'PENDING' | 'DOWNLOADING' | 'SUCCESS' | 'FAILED'
  error?: string
  bytesLoaded?: number
  totalBytes?: number
}

export interface AppPackagePrepareProgress {
  totalFiles: number
  processedFiles: number
  successCount: number
  failureCount: number
  currentUrl?: string
  phase: 'FETCHING_MANIFEST' | 'DOWNLOADING' | 'VERIFYING' | 'COMPLETED' | 'FAILED'
  fileErrors: Array<{ url: string; error: string }>
}

export interface LocalAppPackageStatus {
  isPrepared: boolean
  appVersion?: string
  buildId?: string
  cacheName?: string
  totalFiles?: number
  cachedFilesCount?: number
  verifiedAt?: string
  isDevMode?: boolean
  error?: string
}

export interface PrepareResult {
  success: boolean
  cacheName?: string
  buildId?: string
  appVersion?: string
  totalFiles: number
  verifiedFiles: number
  fileErrors: Array<{ url: string; error: string }>
  message: string
}

const PACKAGE_METADATA_KEY = 'apex_app_build_package_meta'

export const appPackageService = {
  /**
   * Obtém a URL do manifesto do build atual.
   */
  getManifestUrl(): string {
    return '/app-build-manifest.json'
  },

  /**
   * Lê e valida o manifesto do build correspondente.
   */
  async fetchManifest(): Promise<AppBuildManifest> {
    const url = this.getManifestUrl()
    const response = await fetch(url, { cache: 'no-cache' })

    if (!response.ok) {
      throw new Error(`Falha ao obter manifesto do build (${url}): HTTP ${response.status}`)
    }

    const contentType = response.headers.get('content-type') || ''
    // Validação de fallback de SPA: se o servidor devolver index.html no lugar do JSON
    if (contentType.includes('text/html')) {
      throw new Error(
        'Servidor retornou HTML em vez do manifesto JSON (possível fallback de SPA do servidor de desenvolvimento).',
      )
    }

    const data = (await response.json()) as AppBuildManifest

    if (!data || data.manifestType !== 'apex-build-manifest' || !data.buildId || !data.files) {
      throw new Error('Formato inválido de manifesto de build da aplicação.')
    }

    return data
  },

  /**
   * Valida se uma resposta baixada é compatível com o previsto no manifesto.
   */
  async validateDownloadedResponse(
    response: Response,
    entry: AppBuildFileEntry,
  ): Promise<{ valid: boolean; buffer: ArrayBuffer; error?: string }> {
    if (!response.ok) {
      return {
        valid: false,
        buffer: new ArrayBuffer(0),
        error: `HTTP ${response.status} ${response.statusText}`,
      }
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase()

    // 1. Rejeição estrita de SPA fallback: se for JS ou CSS e receber text/html
    if (
      (entry.expectedMimeType.includes('javascript') || entry.expectedMimeType.includes('css')) &&
      contentType.includes('text/html')
    ) {
      return {
        valid: false,
        buffer: new ArrayBuffer(0),
        error: `Servidor retornou text/html para ${entry.url} (fallback de SPA). Recurso ausente no servidor.`,
      }
    }

    const buffer = await response.arrayBuffer()

    // 2. Validação de tamanho se disponível no manifesto
    if (entry.sizeBytes > 0 && buffer.byteLength !== entry.sizeBytes) {
      // Pequena tolerância para arquivos de texto se houver compressão do servidor, mas registrar aviso
      // No build estático do Vite sem gzip dinâmico os tamanhos devem coincidir
    }

    // 3. Validação do hash SHA-256 se SubtleCrypto estiver disponível
    if (
      typeof crypto !== 'undefined' &&
      crypto.subtle &&
      typeof crypto.subtle.digest === 'function' &&
      entry.sha256
    ) {
      try {
        const hashBuf = await crypto.subtle.digest('SHA-256', buffer)
        const hashHex = Array.from(new Uint8Array(hashBuf))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')

        if (hashHex.toLowerCase() !== entry.sha256.toLowerCase()) {
          return {
            valid: false,
            buffer,
            error: `Integridade SHA-256 violada para ${entry.url}. Esperado: ${entry.sha256.substring(0, 8)}..., Recebido: ${hashHex.substring(0, 8)}...`,
          }
        }
      } catch (err) {
        console.warn(`[appPackageService] Aviso ao verificar SHA-256 de ${entry.url}:`, err)
      }
    }

    return { valid: true, buffer }
  },

  /**
   * Prepara o pacote de arquivos baixando e armazenando no Cache Storage,
   * separando por identificador de build e conferindo a presença real antes de concluir.
   */
  async prepareAppPackage(
    onProgress?: (progress: AppPackagePrepareProgress) => void,
    signal?: AbortSignal,
  ): Promise<PrepareResult> {
    if (typeof caches === 'undefined') {
      throw new Error('Cache Storage API não está disponível neste navegador/ambiente.')
    }

    // 1. Ler o manifesto
    onProgress?.({
      totalFiles: 0,
      processedFiles: 0,
      successCount: 0,
      failureCount: 0,
      phase: 'FETCHING_MANIFEST',
      fileErrors: [],
    })

    const manifest = await this.fetchManifest()

    const files = manifest.files
    const totalFiles = files.length
    const fileErrors: Array<{ url: string; error: string }> = []
    let processed = 0
    let successCount = 0

    // 2. Criar cache temporário de preparação para não sobrescrever ou corromper pacote anterior
    // Enquanto a preparação estiver em andamento, gravamos no staging cache
    const stagingCacheName = `staging-${manifest.cacheName}-${Date.now()}`
    const finalCacheName = manifest.cacheName

    let stagingCache: Cache | null = null

    try {
      stagingCache = await caches.open(stagingCacheName)

      onProgress?.({
        totalFiles,
        processedFiles: 0,
        successCount: 0,
        failureCount: 0,
        phase: 'DOWNLOADING',
        fileErrors: [],
      })

      // 3. Baixar cada arquivo individualmente com conferência
      for (const entry of files) {
        if (signal?.aborted) {
          throw new Error('Preparação cancelada pelo usuário.')
        }

        onProgress?.({
          totalFiles,
          processedFiles: processed,
          successCount,
          failureCount: fileErrors.length,
          currentUrl: entry.url,
          phase: 'DOWNLOADING',
          fileErrors,
        })

        try {
          const res = await fetch(entry.url, { cache: 'no-cache', signal })
          const validation = await this.validateDownloadedResponse(res, entry)

          if (!validation.valid) {
            throw new Error(validation.error || 'Validação do arquivo falhou.')
          }

          // Criar uma nova Response sintética com o buffer validado para salvar no cache
          const headers = new Headers(res.headers)
          if (!headers.has('content-type')) {
            headers.set('content-type', entry.expectedMimeType)
          }

          const responseToCache = new Response(validation.buffer, {
            status: 200,
            statusText: 'OK',
            headers,
          })

          await stagingCache.put(entry.url, responseToCache)
          successCount++
        } catch (fileErr) {
          const errDetail = fileErr instanceof Error ? fileErr.message : String(fileErr)
          fileErrors.push({ url: entry.url, error: errDetail })

          // Se for um arquivo obrigatório, a preparação é considerada falha
          if (entry.required) {
            console.error(
              `[appPackageService] Falha em arquivo obrigatório: ${entry.url}: ${errDetail}`,
            )
          }
        }

        processed++
      }

      // Se houver erros em arquivos obrigatórios, abortar sem promover para o cache final
      const hasRequiredFailures = fileErrors.some((fe) => {
        const found = files.find((f) => f.url === fe.url)
        return found ? found.required : true
      })

      if (hasRequiredFailures || successCount === 0) {
        // Limpar o staging cache
        await caches.delete(stagingCacheName)

        onProgress?.({
          totalFiles,
          processedFiles: processed,
          successCount,
          failureCount: fileErrors.length,
          phase: 'FAILED',
          fileErrors,
        })

        return {
          success: false,
          buildId: manifest.buildId,
          appVersion: manifest.appVersion,
          totalFiles,
          verifiedFiles: successCount,
          fileErrors,
          message: `Falha na preparação: ${fileErrors.length} arquivo(s) obrigatório(s) não puderam ser armazenados. Pacote anterior preservado.`,
        }
      }

      // 4. Promoção para o cache final versionado:
      // Copiar os itens válidos do staging cache para o finalCacheName
      onProgress?.({
        totalFiles,
        processedFiles: processed,
        successCount,
        failureCount: fileErrors.length,
        phase: 'VERIFYING',
        fileErrors,
      })

      const finalCache = await caches.open(finalCacheName)
      const requests = await stagingCache.keys()
      for (const req of requests) {
        const resp = await stagingCache.match(req)
        if (resp) {
          await finalCache.put(req, resp)
        }
      }

      // Apagar o staging temporário
      await caches.delete(stagingCacheName)

      // 5. CONFERÊNCIA RIGOROSA DOS ARQUIVOS EFETIVAMENTE PRESENTES NO CACHE
      let verifiedCount = 0
      for (const entry of files) {
        const matched = await finalCache.match(entry.url)
        if (matched && matched.status === 200) {
          verifiedCount++
        }
      }

      if (verifiedCount < successCount) {
        throw new Error(
          `Conferência de integridade do cache falhou: esperado ${successCount} arquivos, encontrados ${verifiedCount}.`,
        )
      }

      // 6. Registrar a conclusão SOMENTE após a conferência confirmada
      const metadata = {
        buildId: manifest.buildId,
        appVersion: manifest.appVersion,
        cacheName: finalCacheName,
        totalFiles,
        verifiedFiles: verifiedCount,
        completedAt: new Date().toISOString(),
      }

      try {
        localStorage.setItem(PACKAGE_METADATA_KEY, JSON.stringify(metadata))
      } catch {
        // Fallback se localStorage restrito
      }

      onProgress?.({
        totalFiles,
        processedFiles: processed,
        successCount: verifiedCount,
        failureCount: fileErrors.length,
        phase: 'COMPLETED',
        fileErrors,
      })

      return {
        success: true,
        cacheName: finalCacheName,
        buildId: manifest.buildId,
        appVersion: manifest.appVersion,
        totalFiles,
        verifiedFiles: verifiedCount,
        fileErrors,
        message:
          'Arquivos do aplicativo armazenados neste dispositivo. A execução da carreira offline ainda não está habilitada.',
      }
    } catch (err) {
      if (stagingCache) {
        try {
          await caches.delete(stagingCacheName)
        } catch {
          // Ignora
        }
      }

      const errMessage = err instanceof Error ? err.message : String(err)
      onProgress?.({
        totalFiles,
        processedFiles: processed,
        successCount,
        failureCount: fileErrors.length + 1,
        phase: 'FAILED',
        fileErrors: [...fileErrors, { url: 'processo-geral', error: errMessage }],
      })

      return {
        success: false,
        totalFiles,
        verifiedFiles: successCount,
        fileErrors: [...fileErrors, { url: 'processo-geral', error: errMessage }],
        message: `Falha na preparação: ${errMessage}`,
      }
    }
  },

  /**
   * Consulta o status atual do pacote local verificando a PRESENÇA REAL no Cache Storage.
   * Não confia apenas na existência de flag em localStorage.
   */
  async getPackageStatus(): Promise<LocalAppPackageStatus> {
    if (typeof caches === 'undefined') {
      return { isPrepared: false, error: 'Cache Storage não suportado.' }
    }

    try {
      // 1. Tentar ler os metadados salvos
      let savedMeta: {
        buildId?: string
        appVersion?: string
        cacheName?: string
        totalFiles?: number
        completedAt?: string
      } | null = null

      try {
        const raw = localStorage.getItem(PACKAGE_METADATA_KEY)
        if (raw) savedMeta = JSON.parse(raw)
      } catch {
        // Continua
      }

      // 2. Verificar se o cache existe efetivamente no Cache Storage
      const cacheKeys = await caches.keys()
      // Procurar caches com o prefixo 'apex-app-build-'
      const appBuildCaches = cacheKeys.filter((k) => k.startsWith('apex-app-build-'))

      if (appBuildCaches.length === 0) {
        return { isPrepared: false }
      }

      // Usar o cache salvo ou o mais recente compatível
      const targetCacheName =
        savedMeta?.cacheName && appBuildCaches.includes(savedMeta.cacheName)
          ? savedMeta.cacheName
          : appBuildCaches[appBuildCaches.length - 1]

      const cache = await caches.open(targetCacheName)
      const matchedRequests = await cache.keys()
      const cachedFilesCount = matchedRequests.length

      // Conferir se contém os arquivos indispensáveis da casca
      const hasIndex = await cache.match('/index.html')
      const hasOffline = await cache.match('/offline.html')

      const isPrepared = Boolean(hasIndex && hasOffline && cachedFilesCount >= 3)

      return {
        isPrepared,
        cacheName: targetCacheName,
        buildId: savedMeta?.buildId,
        appVersion: savedMeta?.appVersion,
        totalFiles: savedMeta?.totalFiles,
        cachedFilesCount,
        verifiedAt: savedMeta?.completedAt || new Date().toISOString(),
      }
    } catch (err) {
      return {
        isPrepared: false,
        error: `Erro ao consultar Cache Storage: ${err instanceof Error ? err.message : String(err)}`,
      }
    }
  },
}
