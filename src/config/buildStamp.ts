/**
 * MARCA DE BUILD — identifica versão, commit e entrega DENTRO do bundle.
 *
 * POR QUE ESTE ARQUIVO EXISTE (P0, 30/12/2026)
 *
 * Publiquei uma versão dizendo que estava no ar. O build do Skip tinha morrido
 * com exit 137 (OOM), e o `publish` seguinte publicou o bundle ANTERIOR — e o
 * `skip_project_status` mostrava o commit novo mesmo assim. Tudo PARECIA certo.
 * Eu só descobri procurando uma string nova dentro do `assets/index-*.js`.
 *
 * A marca abaixo é compilada LITERALMENTE para dentro do bundle. Lendo o arquivo
 * que o servidor entrega, dá para dizer qual versão e qual commit estão ali —
 * sem adivinhar, sem confiar no painel.
 *
 * REGRA: `ENTREGA` muda a CADA publicação. Se o bundle servido não contém a
 * string da entrega que acabou de sair, ele NÃO é o bundle novo, e a entrega não
 * pode ser declarada.
 */

export const BUILD = {
  version: '0.0.1025',
  commit: 'RD02-FECHAMENTO-1',
  builtAt: '2026-12-30T22:00Z',
  /** Trocar em toda publicação. É a prova de que o bundle servido é este. */
  entrega: 'RD02-FECHAMENTO-1-20261230',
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

/** Uma linha para a tela: `0.0.1012 · buildstamp · LIV02-P0-20261230A` */
export function assinaturaDeBuild(): string {
  return `${BUILD.version} · ${BUILD.commit} · ${BUILD.entrega}`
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
