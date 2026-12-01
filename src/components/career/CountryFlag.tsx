/**
 * CountryFlag — bandeira do país como imagem (AJUSTE 07)
 *
 * Por que imagem e não emoji: o emoji de bandeira depende da fonte do sistema.
 * No Windows — que é onde o proprietário testa — o Chrome não tem fonte de
 * bandeira e mostra as duas letras ("BR", "GB"), que é exatamente o visual
 * técnico que queremos eliminar.
 *
 * Fonte das imagens: flagcdn (CDN pública de bandeiras, SVG). O código do país
 * vem do catálogo do próprio jogo (`driver.codigoPais`, ISO 3166-1 alfa-2).
 *
 * Sem código, com código inválido ou com falha de rede, cai num retângulo
 * neutro com o código — nunca quebra o layout e nunca mostra nada técnico
 * além da sigla de 2 letras do país, que é o que a própria F1 usa na TV.
 */
import { useState } from 'react'

/** Nome do país em português, para leitor de tela e tooltip. */
const NOME_PAIS: Record<string, string> = {
  AR: 'Argentina',
  AT: 'Áustria',
  AU: 'Austrália',
  BE: 'Bélgica',
  BR: 'Brasil',
  CA: 'Canadá',
  CH: 'Suíça',
  CN: 'China',
  CO: 'Colômbia',
  CZ: 'Chéquia',
  DE: 'Alemanha',
  DK: 'Dinamarca',
  EE: 'Estônia',
  ES: 'Espanha',
  FI: 'Finlândia',
  FR: 'França',
  GB: 'Reino Unido',
  GR: 'Grécia',
  HU: 'Hungria',
  ID: 'Indonésia',
  IE: 'Irlanda',
  IL: 'Israel',
  IN: 'Índia',
  IT: 'Itália',
  JP: 'Japão',
  KR: 'Coreia do Sul',
  LV: 'Letônia',
  MX: 'México',
  MY: 'Malásia',
  NL: 'Países Baixos',
  NO: 'Noruega',
  NZ: 'Nova Zelândia',
  PE: 'Peru',
  PL: 'Polônia',
  PT: 'Portugal',
  PY: 'Paraguai',
  RO: 'Romênia',
  RS: 'Sérvia',
  RU: 'Rússia',
  SE: 'Suécia',
  SG: 'Singapura',
  SI: 'Eslovênia',
  SK: 'Eslováquia',
  TH: 'Tailândia',
  TR: 'Turquia',
  UA: 'Ucrânia',
  US: 'Estados Unidos',
  UY: 'Uruguai',
  VE: 'Venezuela',
  ZA: 'África do Sul',
}

export function nomeDoPais(codigo?: string | null): string {
  if (!codigo) return 'País não informado'
  return NOME_PAIS[codigo.toUpperCase()] || codigo.toUpperCase()
}

interface Props {
  /** Código ISO de 2 letras (`driver.codigoPais`). */
  codigo?: string | null
  /** Largura em px. Altura é proporcional (3:2). */
  width?: number
  className?: string
}

/**
 * Bandeira circular ou retangular do país.
 * `rodada` desenha em círculo (para avatar); padrão é retângulo arredondado.
 */
export function CountryFlag({
  codigo,
  width = 20,
  className = '',
  rodada = false,
}: Props & { rodada?: boolean }) {
  const [falhou, setFalhou] = useState(false)
  const code = (codigo || '').toUpperCase()
  const valido = /^[A-Z]{2}$/.test(code)
  const altura = Math.round(width * (rodada ? 1 : 0.67))

  if (!valido || falhou) {
    // Sem bandeira: retângulo neutro com o código. Nunca quebra a linha.
    return (
      <span
        title={nomeDoPais(code)}
        aria-label={nomeDoPais(code)}
        className={`inline-flex items-center justify-center bg-muted text-[8px] font-mono text-muted-foreground shrink-0 ${
          rodada ? 'rounded-full' : 'rounded-sm'
        } ${className}`}
        style={{ width, height: rodada ? width : altura }}
      >
        {code || '—'}
      </span>
    )
  }

  return (
    <img
      src={`https://flagcdn.com/w40/${code.toLowerCase()}.png`}
      alt={nomeDoPais(code)}
      title={nomeDoPais(code)}
      loading="lazy"
      width={width}
      height={altura}
      onError={() => setFalhou(true)}
      className={`shrink-0 object-cover ring-1 ring-border/40 ${
        rodada ? 'rounded-full' : 'rounded-sm'
      } ${className}`}
      style={{ width, height: rodada ? width : altura }}
    />
  )
}

export default CountryFlag
