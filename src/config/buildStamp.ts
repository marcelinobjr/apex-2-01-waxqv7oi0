/**
 * MARCA DE BUILD — identifica versão, commit e entrega DENTRO do bundle.
 *
 * POR QUE ESTE ARQUIVO EXISTE (P0, 30/12/2026)
 *
 * Publiquei uma versão dizendo que estava no ar. O build do Skip tinha morrido
 * com exit 137 (OOM), e o `publish` seguinte publicou o bundle ANTERIOR — e o
 * `skip_project_status` mostrava o commit novo mesmo assim. Tudo PARECIA certo.
 *
 * A marca abaixo é compilada LITERALMENTE para dentro do bundle. Lendo o arquivo
 * que o servidor entrega, dá para dizer qual versão e qual commit estão ali —
 * sem adivinhar, sem confiar no painel.
 *
 * REGRA: `entrega` muda a CADA publicação. Se o bundle servido não contém a
 * string da entrega que acabou de sair, ele NÃO é o bundle novo, e a entrega não
 * pode ser declarada.
 */

export const BUILD = {
  version: 'nao-identificada',
  commit: 'nao-identificado',
  builtAt: 'nao-identificado',
  /**
   * VIS-T08 — quando o manifesto não responder, a tela diz NÃO IDENTIFICADA.
   * Apresentar `0.0.1055` como se fosse a versão atual foi o defeito: um número
   * antigo passando por verdadeiro é pior que não ter número.
   */
  entrega: 'nao-identificada',
} as const

export interface MarcaDeBuild {
  version: string
  commit: string
  builtAt: string
  entrega: string
}

export function marcaDeBuild(): MarcaDeBuild {
  return { ...BUILD }
}

/**
 * Uma linha para a tela, vinda do MANIFESTO DE BUILD.
 *
 * VIS-T08 — o vídeo mostrava `0.0.1055 · CARENAGEM-01 · CARENAGEM-01-20261231`
 * porque esses três valores estavam CONGELADOS neste arquivo desde 31/12.
 * A versão efetiva da aplicação não mora aqui: mora em
 * `app-build-manifest.json`, que é gerado pelo próprio build e diz
 * `appVersion`, `buildId` e `generatedAt`. Este arquivo passa a ler de lá.
 *
 * `assinaturaDeBuild()` devolve o que já se sabe (constante) e é atualizada
 * quando o manifesto chega — assim a tela nunca mostra número inventado.
 */
let marcaDoManifesto: MarcaDeBuild | null = null
let promessaDoManifesto: Promise<void> | null = null

/** Lê `app-build-manifest.json` — a fonte confiável da versão efetiva. */
export function carregarManifesto(baseUrl = import.meta.env.BASE_URL || '/'): Promise<void> {
  if (promessaDoManifesto) return promessaDoManifesto
  promessaDoManifesto = fetch(`${baseUrl}app-build-manifest.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((m: { appVersion?: string; buildId?: string; generatedAt?: string } | null) => {
      if (!m || !m.appVersion) return
      marcaDoManifesto = {
        version: String(m.appVersion).replace(/^v/, ''),
        commit: String(m.buildId ?? '—'),
        builtAt: String(m.generatedAt ?? '—'),
        entrega: String(m.buildId ?? '—'),
      }
    })
    .catch(() => {
      // Sem manifesto a tela mostra a constante; não inventa versão.
    })
  return promessaDoManifesto
}

/** Uma linha para a tela: versão efetiva do build, não constante antiga. */
export function assinaturaDeBuild(): string {
  const m = marcaDoManifesto ?? BUILD
  return `${m.version} · ${m.commit} · ${m.builtAt}`
}

/** A marca efetiva: manifesto quando disponível, constante como reserva. */
export function marcaEfetiva(): MarcaDeBuild {
  return marcaDoManifesto ?? { ...BUILD }
}

/**
 * Confere o bundle em execução contra o que se espera no ar.
 * Devolve `ok:false` com o motivo quando não bate — é o que impede declarar
 * uma entrega sem confirmação.
 */
export function conferirBundle(esperado: { version?: string; entrega?: string }): {
  ok: boolean
  motivo?: string
  marca: MarcaDeBuild
} {
  const marca = marcaDeBuild()
  if (esperado.entrega && marca.entrega !== esperado.entrega) {
    return {
      ok: false,
      motivo: `o bundle servido é da entrega ${marca.entrega}, e a esperada era ${esperado.entrega}`,
      marca,
    }
  }
  if (esperado.version && marca.version !== esperado.version) {
    return {
      ok: false,
      motivo: `o bundle servido é a versão ${marca.version}, e a esperada era ${esperado.version}`,
      marca,
    }
  }
  return { ok: true, marca }
}
