/**
 * APEX201-UX-02 — tipos compartilhados das fichas técnicas (02.02 e 02.03).
 * Componentes de apresentação: quem abre a ficha preenche com dados reais
 * da carreira ativa. Campos com `null`/`undefined` recebem estado explícito
 * ("Indisponível") — nunca valor fabricado.
 */

export interface DossierDriverLine {
  id: string
  nome: string
  sigla: string
  pais: string
  codigoPais?: string
  retrato?: string
  funcao: string
  ovr: number
  /** Posição/pontos do campeonato OFICIAL (não recalculado). */
  campeonato?: { posicao: number; pontos: number }
  campeonatoIndisponivel?: string
}

export interface DossierContribution {
  pilotoId: string
  pilotoNome: string
  /** Pontos conquistados POR esta equipe (inclui trocas/substituições). */
  pontos: number
  maxPontos: number
  percentual?: number
}

export interface DossierTeamData {
  id: string
  nome: string
  sigla: string
  nacionalidade: string
  codigoPais?: string
  emblema?: string
  corPrimaria: string
  gerenciada: boolean
  vitorias: number
  temporada?: { ano: number; etapaAtual: number; etapasTotal: number }
  construtores?: {
    posicao?: number
    pontos?: number
    naoIniciada?: string
  }
  escalacao: DossierDriverLine[]
  reserva: DossierDriverLine | null
  contribuicao: DossierContribution[]
  onAbrirPiloto?: (id: string) => void
}

export interface DossierDriverData {
  id: string
  nome: string
  sigla: string
  nacionalidade: string
  codigoPais?: string
  retrato?: string
  funcao?: string
  ovr: number
  moralLabel?: string
  condicaoLabel?: string
  campeonato?: { posicao: number; pontos: number }
  campeonatoIndisponivel?: string
  nomeEquipe: string
  emblemaEquipe?: string
  corEquipe: string
  atributos: {
    ritmo: number | null
    consistencia: number | null
    gestaoPneus: number | null
    feedbackTecnico: number | null
  }
  vinculo?: {
    funcao: string
    salarioAnual?: string
    vigencia?: string
    status?: string
  }
  contratoFuturo?: {
    equipe: string
    temporadaInicio: string
    duracao: string
    salarioAnual?: string
    status: string
  } | null
}

/** ISO-3166 → emoji de bandeira (mesma regra usada no Dashboard). */
export function bandeiraIso(codigo: string | undefined): string {
  if (!codigo || codigo.length !== 2) return '🏳️'
  const base = 0x1f1e6
  const [a, b] = codigo.toUpperCase()
  return String.fromCodePoint(base + a.charCodeAt(0) - 65, base + b.charCodeAt(0) - 65)
}
