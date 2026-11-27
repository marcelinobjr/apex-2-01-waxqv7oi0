/**
 * Tipos canônicos para o Manifesto de Arquivos Reais do Build (Vite).
 * Utilizado para armazenamento local explícito via Cache Storage (OFFLINE-01B-B1).
 */

export interface AppBuildFileEntry {
  /**
   * Caminho relativo/URL a partir da raiz (ex: "/assets/index-B1a2c3.js", "/offline.html")
   */
  url: string
  /**
   * Categoria do arquivo no build
   */
  category: 'html' | 'js-entry' | 'js-chunk' | 'css' | 'asset' | 'contingency'
  /**
   * Tamanho em bytes no disco do build
   */
  sizeBytes: number
  /**
   * Hash SHA-256 em hexadecimal calculado sobre o conteúdo final gerado pelo build
   */
  sha256: string
  /**
   * MIME type esperado para validação
   */
  expectedMimeType: string
  /**
   * Se este arquivo é obrigatório para o pacote ser considerado completo
   */
  required: boolean
}

export interface AppBuildManifest {
  /**
   * Identificador do manifesto canônico
   */
  manifestType: 'apex-build-manifest'
  /**
   * Versão canônica da aplicação (ex: "v0.0.217")
   */
  appVersion: string
  /**
   * Identificador de build único baseado no hash do conteúdo combinado
   */
  buildId: string
  /**
   * Nome canônico do cache no Cache Storage para este build
   * ex: "apex-app-build-v0.0.217-a1b2c3d4"
   */
  cacheName: string
  /**
   * Timestamp ISO do momento da geração
   */
  generatedAt: string
  /**
   * Modo do build Vite ("production" | "development")
   */
  buildMode: string
  /**
   * Total de arquivos listados
   */
  totalFiles: number
  /**
   * Tamanho total combinado em bytes
   */
  totalSizeBytes: number
  /**
   * Lista ordenada dos arquivos do build
   */
  files: AppBuildFileEntry[]
}
